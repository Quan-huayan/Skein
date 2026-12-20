# Cordis 执行语义与可选插件

> 适用版本：`cordis@4.0.0-rc.13`。本文只记 Skein 必须依赖的执行事实，不代替 Cordis 文档。

## 1. inject 是硬依赖，没有 optional 语法

插件模块的 `inject` 是数组时，每个名字都是硬依赖：

```ts
export const inject = ['nodes', 'protocols']
```

Cordis 在插件执行前检查这些服务。任一服务缺失，fiber 停在 `PENDING`，`apply` 不执行；
服务后来出现时，fiber 会自动重新激活。

`inject` 写成对象也不是“required / optional”：

```ts
// 这会依赖两个名字叫 required 和 optional 的服务。
export const inject = { required: ['a'], optional: ['b'] }
```

## 2. await 不是激活验收

Cordis 的 fiber 是 thenable，但 `await fiber` 只等当前正在进行的生命周期：

- `apply` 抛错时 reject；
- 依赖缺失、fiber 停在 `PENDING` 时，`await` 仍会 resolve。

所以 `await ctx.use(plugin)` 不能证明插件已经激活。启动代码必须读取
`fiber.state`：`PENDING = 0`、`LOADING = 1`、`ACTIVE = 2`、`FAILED = 3`、
`DISPOSED = 4`、`UNLOADING = 5`。Skein 的 `boot` 在全部 bundle 条目装完后统一验收
`state === 2`；enabled 但未激活的插件会让启动失败并指出未满足的 `inject`。

这条验收能抓住两类配置错误：

- required 插件依赖了一个可选插件（关掉后者就起不来）；
- 插件把可选服务误写进 `inject`，导致它永远不会激活，而现场看不出报错。

## 3. 可选服务只有两种正经写法

### 3.1 可选伴侣：子 fiber

不要把可选服务写进顶层 `inject`，而是在 `apply` 里用 `ctx.inject` 建子 fiber：

```ts
export const inject = ['nodes', 'protocols']

export function apply(ctx: Context) {
  // 协议本体不依赖 commands / workbench。
  ctx.inject(['commands', 'workbench'], (sub) => {
    sub.commands.register({ plugin: 'label', name: 'open' }, () => { /* ... */ })
  })
}
```

父插件立即激活；子 fiber 只在两个服务都存在时激活。服务消失时子 fiber 自动
dispose，服务回来时自动重新加载。Skein 当前使用这个模式的例子：

- TODO / 日程的 `status` 摘要：状态栏插件停用时它们照常工作；
- 标签 / 入口的顶栏创建 UI：`commands` / `workbench` 不在时协议本体仍在。

### 3.2 使用点软读：ctx.get

在确实只需要“有就用”的调用点，用：

```ts
const status = ctx.get('status', false)
status?.register(/* ... */)
```

`ctx.get(name)` 默认 `strict = true`，只返回已激活服务；`ctx.get(name, false)` 连未激活
的提供者也能看到，通常用于测试或诊断。

注意：已激活插件里直接访问未在 `inject` 中声明的 `ctx.foo` 会抛
`cannot get property "foo" without inject`；只有 root 上下文会静默返回 `undefined`。
不要用“多调一次 `ctx.get` 兜底”来掩盖本应属于协议或可选子 fiber 的依赖。

## 4. Skein 的启动与热插拔

### 4.1 启动

1. 把 `fs` / `store` 放进各自的 `isolate` scope，并装原语 provider；
2. 按 bundle 顺序装 `required !== false` 的插件；
3. 用 settings 的 `plugin.<id>` 决定每个 `required: false` 插件是否加载；
4. **全部条目装完后**，统一 await 并验收每个已加载 fiber 的 `state === 2`；
5. `app/ready`；
6. 返回 `BootedApp.plugins`（`required` / `enabled` 的真实启动状态）。

### 4.2 运行中装卸

`plugin.<id>` 的 settings 变化会被 host 直接翻译成 fiber 装卸，不需要重启：

- 关闭：`fiber.dispose()`。插件服务、协议、命令、设置分区、全局监听、浮层和插件 surface
  由 Cordis effect / 插件自己清理；owner 节点留在节点数据里。
- 打开：`ctx.use(plugin)`，重新验收 `state === ACTIVE`。`app.plugins` 里的
  `enabled` 更新为真实状态。
- 同一个 id 的切换串行化，快速连点时不会并发装卸同一个插件。
- 启动时已关闭的插件不创建 fiber；之后打开时才创建。

热插拔后的两个补通知：

- `plugins/changed`：供需要平台级后续初始化或清理的插件使用（例如 AI 刷新 MCP、
  旧 UI 状态栏处理 hot-load 后的 stale 节点）。
- `protocols/changed`：owner / 协议注册变化，workbench 等解释器需要重绘已有节点。
  没有协议时节点显示未解释占位，而不是删节点。

### 4.3 插件 UI 必须随插件走

热拔掉插件时，不能把它的界面留在主壳里。当前约束：

- 顶栏按钮来自命令贡献，commands/changed 后 toolbar 自动增删；
- 打开中的浮层、面板、表单、全局键盘监听由插件的 effect 关闭 / 注销；
- 收纳槽 pill / 拖入目标是 `organize-v2` 的 `WorkbenchSurface`；workbench 只提供
  `registerSurface(surface)`，不知道收纳、整理或视图面板的存在（列表里的 hidden 分组仍是
  workbench 通用能力）；
- workbench 只保留通用的画布 / 列表渲染与 `registerSurface` 扩展点，插件 surface
  随插件卸载从 chrome 层移除。

## 5. 插件缺席与节点数据

插件可选化不等于删数据：

- owner 插件不在时，节点仍留在 `.skein/nodes.json`；
- `ctx.protocols.resolve(node)` 返回 `null`，workbench 显示未解释占位；
- 重新启用插件后，owner 自己的协议会重新解释原节点。

因此关闭 label / entry / status 等功能插件后，既有节点不会丢，也不会被迁移成别的 owner。

## 6. 当前 v2 profile

`@skein/bundle-v2` 是 15 个 required + 13 个 optional：

- **required**：storage、meta、protocols、commands、screen、settings、markdownView、note、
  block、editor、relation、workbench、appearance、i18n、toolbar。
- **optional**：command-palette、help、label、entry、search-v2、organize-v2、status、
  export-pdf-v2、todos、schedule、ai、pdf-v2、macro-v2。

标签与入口的创建命令已从 dev 入口移回各自插件，dev 壳不再引用 `ctx.labels` /
`ctx.entryNodes`。命令只在 `commands` 与 `workbench` 同时可用时挂载。

## 7. 验收

- `packages/host/test/boot.spec.ts`：缺依赖的插件让 boot 失败；`ctx.inject` 子 fiber 不阻塞父插件；
  旧 UI 的 search / status 也能通过 `plugin.<id>` 热插拔。
- `apps/dev/test/v2-pluggable.spec.ts`：八类插件 required=false；八个一起停用仍能启动；
  label / entry 节点保留为未解释；创建 UI 仍由插件自己注册并落节点；**13 个可选插件逐个
  关闭 / 打开都无需重启**；标签节点在热拔掉后立即退化为占位，热插回后恢复；organize
  卸载时收纳槽 surface 一起消失；插件打开的搜索 / 命令面板浮层会随卸载关闭。
- workbench 测试断言：不在 bundle 里装 organize 时，`.skein-workbench-stow` 不存在；
  organize 卸载时它也被移除。
- 浏览器验证：可选插件全部停用后，15 个核心仍在，todos / schedule 仍可用，
  status / labels / entryNodes / noteSearch 服务不存在，画布正常且控制台无错误。
