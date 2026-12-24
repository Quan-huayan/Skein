# 实施记录

> 设计见 [design.md](design.md)。这里只记状态、验收、偏差与下一轮，不放设计判断。
>
> 以下为历史实施记录；早期包名、文件和路径用于记录当时的决策，当前结构以 [architecture.md](architecture.md) 与 [stage.md](stage.md) 为准。

## 状态

| 切片 | 状态 | 用户可见结果 | 验收 |
|---|---|---|---|
| V0 骨架 | ✅ 完成 | 打开工作区、网格可平移缩放、关掉重开视角还在 | 种子 `workspace.json`；`ui.applyDoc` 渲染根 `canvas`；相机写 meta 并恢复 |
| V1 第一张卡片 | ✅ 完成 | 现成 md vault 自动出卡片；新建笔记；拖动卡片，重启位置不变；改名不断链 | `(note, card)`、placement 持久化、md ↔ 节点一一对应、UUID 生效 |
| 空间自由化 | ✅ 完成 | 卡片拖进 dock 变按钮，拖回画布变卡片 | 角色重解析、doc 只改 parent / placement、md hash 不变、重启形态不变 |
| V3 编辑闭环 | ✅ 完成 | CodeMirror 编辑、保存、外部改动可见、block 拖到画布 | 原子写回、hash 更新、unresolved、block 定位 |
| V4 收口 | ✅ 完成 | 10k 投影 62ms、拷走可读、冲突只读、缺插件占位 | 性能 + 自足 + 冲突 + 占位四条同时过 |
| V6.1 UI 刷新 | ✅ 完成 | 深/浅/跟随系统主题、字体插件、双栏设置、屏幕边缘停靠、圆形开场、笔记七形态、搜索重做、删除笔记、中英文 | 179 tests；typecheck/build；真实 Chromium 1440/760；axe 深浅 0 violations |
| V7 视图与整理 | ✅ 完成 | 画布 / 列表切换、行角色、收纳槽往返、显式整理与一次撤销；停靠几何修复 | 195 tests；Chromium 列表滚动 / 整理不重叠 / 停靠不再重叠；axe 0 |
| V8 扩展插件与交互 | ✅ 完成 | 关系节点直接插入 / 内联编辑 / 形态；代码块高亮；AI / 状态栏 / TODO / 日程 / PDF / 导出 PDF / 宏 | 211 tests；typecheck、tsc -b、Vite build 通过 |
| V9 外部软件入口 | ✅ 完成 | 顶栏「入口」把 URL / Deep Link 做成可拖动、可连线的 entry 节点；插件可注册新入口类型 | 216 tests；typecheck、tsc -b、Vite build 通过 |
| V10 节点协议内核 | ✅ 完成 | `NodeRecord` 目标类型、`ctx.protocols` owner / 协议 / role 解析、`ctx.nodes` owner 绑定节点 store（持久化到 `.skein/nodes.json`）；旧 Node/UI 模型与兼容层已删除 | 223 tests；typecheck、tsc -b、Vite build 通过 |
| V11 协议驱动工作台 | ✅ 完成 | protocol workbench、note / label / entry / relation / block 协议、stage surface、Flowing UI、搜索、PDF、宏、AI 与全部面板均已迁入；旧版界面 与兼容壳已删除 | 见最终清理记录 |

测试：见 `pnpm test`；Rust 3 个用例（`cargo test`）。
构建：`pnpm build`（tsc 项目引用）；`pnpm --filter @skein/app-dev build`（Vite）。

## V0 交付

- **协议**：`@skein/protocol` 保持 types-only；`Context` / `Events` 声明合并、Node / WorkspaceDoc / DocOp、Storage / Meta / Index / Commands / UI / Workspace 契约、Host 原语 `FsHost` / `StoreHost`。
- **Host**：bootstrap 把 `fs` / `store` 放进各自 `isolate` scope，再按 `@skein/bundle` 顺序装插件；`@skein/host/dev` 提供 memory / localStorage 两套原语。
- **storage-fs**：路径校验、SHA-256、条件写冲突、原子写（Host）、watch、外部改动补 hash、origin 跳过自己的写入。
- **meta-sqlite**：按调用者 fiber 分片、不透明 JSON、watch；`index` 以同一 store 做 Derived 缓存。
- **ui**：`applyDoc` → 角色解析 → retained DOM；free / dock / flow / overlay 布局；相机 pan/zoom、网格、几何 API；ViewState 写 meta（固定 ui 分片）。
- **workspace**：纯函数 `apply(doc, op)`、schema 迁移、校验、防抖保存、冲突只读、种子 doc。
- **dev harness**：`apps/dev`，localStorage 持久化 vault + meta。

## V1 交付

- **`@skein/plugin-text`**：md codec（标题 / 摘要 / wikilink / embed，只读 frontmatter）、`.skein/ids.json` UUID ↔ path、`(note, card)` adapter、卡片内容缓存。
- **首次铺卡**：无 `workspace.json` 的现成 vault 打开时，workspace 建种子 doc，text 扫 `*.md`、分配 UUID、按网格放卡；已有 workspace 不重复铺卡。
- **新建笔记**：`note.create` 写 `notes/untitled-*.md` → ids.json → doc 节点（文件先、doc 后）；dev harness 的按钮 / 双击空白 / Ctrl+N 触发。
- **拖动**：卡片 pointer 拖动只做预览，抬起发 `ui/move-intent`；workspace 落 `move` DocOp 并防抖写盘；同父移动不重排兄弟顺序。
- **改名 / 重绑**：`note.rename` 走 storage.rename 并更新映射，ref（UUID）不变；外部改名走 unresolved → `note.rebind` 手动重绑（P1 默认，不做哈希推断）。
- **内容刷新**：storage watch → 重读 md → `ui.invalidate()`；缺失文件渲染成占位卡，节点留在 doc。
- **注册时序**：adapter 注册后 workspace 重新投影（`ui/registry-changed`），避免启动时先投影成占位。

## 交付

- **种子 dock**：`createSeedDoc` 生成 `dock-main`（type `dock`，placement `24,24,760,56`）；空 dock 显示“把卡片拖到这里”。dock 是种子容器，不是代码里的区域。
- **`(note, shortcut)`**：text 注册紧凑按钮角色；同一 note 在 canvas 是 card、在 dock 是 shortcut，数据一行不动。
- **落点判定**：拖动时取指针下深度最深、且目标 `accept` 能解析出非占位角色的容器；预览只做位移，不跑 layout。free 目标写 placement，dock / flow / overlay 保留 placement。
- **角色重解析**：workspace 只落 `move` DocOp（parent + placement），`applyDoc` 重新解析角色；doc 不存 role。
- **P2 启动对账**：`.skein/ids.json` 记 `seeded`；首次铺卡中断后下次补完；`seeded` 之后用户删卡不会被自动补回（A3）。
- **P2 operation 分组**：`ctx.extend({ [Symbol.for('skein.operation')]: { id } })`；storage 事件带 `operation`；workspace 的防抖写盘沿用同一次交互的 operation。
- **悬空 ref**：缺失文件 / 未知 UUID 渲染占位，节点留在 doc，不自动删除。

验收测试：`packages/plugin-text/test/.spec.ts`；浏览器 CDP 实测“卡片 → dock → 卡片 → 刷新”，md localStorage 字节不变、位置与形态保留。

## V3 交付

- **编辑器**：`note.open` 打开 transient overlay（CodeMirror 6 + markdown 语言 + 暗色主题 + 自动换行）；`Mod-s` / 保存按钮写回，`Esc` / 关闭退出。
- **写回**：`note.save` 先读当前文件 hash；带 `baseHash` 的条件写不匹配就报 conflict，不覆盖；成功后更新缓存、卡片、编辑器 baseHash。
- **外部改动**：storage watch 更新缓存；编辑器未 dirty 时同步外部内容，dirty 时提示“外部已修改；保存会冲突”；文件删除后编辑器禁用保存、卡片变占位。
- **block**：md → block（heading 路径 / 段内序号 / FNV-1a 短哈希，代码块整体算一块）；block 列表可拖到画布或点“放置”；ref 只记 `(note UUID, heading, index, hash)`，md 不改。
- **定位跟随**：先按 heading + index + hash 精确命中；前置插入后按 hash 在同 heading / 全文里跟随；block 内容被改则渲染占位，节点保留。
- **block adapter**：`(block, card)` 渲染块文本 + 来源；点击回到来源笔记编辑器。

验收测试：`packages/plugin-text/test/blocks.spec.ts`、`packages/plugin-text/test/v3.spec.ts`；浏览器 CDP 实测“点卡片 → 编辑 → 保存 → 拖 block 到画布 → 刷新”，文件字节只在保存时变化，block 放置不动 md。

## V4 交付

- **10k 全量投影**：jsdom 实测 **62ms**（`packages/plugin-ui/test/perf.spec.ts`，断言 <500ms）。doc → tree / 角色 / box / absolute 全量算；free 容器只给视口 + 160 世界单位的节点建 DOM，culling 之外仍可 `hitTest` / `query`。
- **相机**：pan / zoom 立即更新 content layer transform 与网格，并按 16ms 重建可视 DOM；平移到远处会补建对应节点。
- **四条验收**：`packages/host/test/v4.spec.ts`
  1. 自足：只拷 `workspace.json` / `.skein/ids.json` / `*.md` 到新 Host（空 meta），内容、dock 形态、placement 都在；
  2. 冲突：外部改 `workspace.json` 后写回进只读，文件不被覆盖；
  3. 缺插件：未知 type 渲染占位，doc 行不变；
  4. 10k：见上。
- **core 静态检查**：`packages/host/test/v4.spec.ts` 扫描 `packages/host/src` + `packages/protocol/src`，去注释/字符串后没有 note / block / map 标识符。`BlockLocator` 移到 text，protocol 的 `EntityRef.locator` 变成 `unknown`。
- **迁移兼容子集**：`.obsidian/app.json` 只读新文件目录；wikilink 解析进 index（未解析不伪造）；frontmatter 原样保留；`.canvas` 不读。
- **Tauri 壳**：`packages/host/src-tauri` 的 Rust 命令（fs 原子写 / SQLite store / notify watch）；`@skein/host/tauri` 提供 `createTauriHost(api)`；dev 前端在 `__TAURI_INTERNALS__` 下自动改用 Tauri host。
- **Rust 工具链**：rustup stable **1.100.0** + rustfmt / clippy。本机无 sudo，用 `scripts/setup-linux-tauri.sh` 把 196 个 apt 包解到 `~/.local/skein-sysroot` 并修好 pkg-config / 链接路径；结果：`cargo check` ✅、`cargo test`（3 passed）✅、`cargo build` ✅（debug 二进制 197 MB）。
- **GUI 验证**：直接运行仍会找系统路径 `/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitNetworkProcess`；用 `proot -b` 把 sysroot 里的 helper 映射过去后，Tauri 窗口经 **WSLg** 出现在 Windows 桌面（已截图确认；HUD 显示 `host: tauri`）。WSL 缺中文字体导致方框，复制 `C:\Windows\Fonts\msyh.ttc` 等后修复。启动命令封装在 `scripts/run-tauri-wslg.sh`。

## 与设计/环境的偏差

1. **Tauri 运行环境**：rustup 已装，cargo check / test / build 通过；系统级 webkit2gtk helper 不在默认路径，直接运行失败，但用 proot 绑定 helper + WSLg 已实际打开 Tauri 窗口。浏览器 dev host 仍是日常验收路径。
2. **dock 的可达性**：纯 `(父角色, 类型)` 公式下 `group` 在 canvas 里总是 `canvas`，dock 不可达。ui 另提供 `dock` 类型（supports 只有 `dock`），种子工具栏用它；design §6.2 已注明。
3. **text 的依赖**：为首次铺卡与 `note.*` 命令，text inject `workspace` + `commands`（design §4.4 已同步）；打开内容仍走命令，doc 写入仍只经 workspace。
4. **`workspace.fresh`**：区分“本次新建种子”与“已有 workspace”，契约加只读标记；design §7.7 已同步。
5. **ids.json 结构**：canonical 是 `{ version: 1, notes: { [uuid]: { path } }, seeded? }`；path → UUID 是内存派生索引。同一路径挂多个 UUID 时保留第一个、丢弃后面的并告警。
6. **operation 的实现方式**：Cordis 4 的 Context 拒绝访问未 inject 的属性，所以 operation 走 `Symbol.for('skein.operation')` 作为 `ctx.extend` 的键；事件上只暴露字符串 id。没有为每次拖动自动生成 operation，留到 v1 之后的 undo / history。
7. **P2 的对账标记**：`seeded` 放在 `.skein/ids.json`，是 text 的 Data；不是 doc 字段，也不改变 ref 解析。
8. **外部改名的临时 UUID**：外部改名被当成 delete + create 时，新路径会先拿一个新 UUID；`note.rebind` 会把目标路径改绑到原 UUID，并丢弃那个临时映射（不做哈希推断）。
9. **dock 几何**：种子 dock 固定 760×56；窗口自适应仍未做，后置。
10. **角色词表常量不在 protocol**：protocol 保持 types-only，`ROLE` / `CONTAINER_ACCEPT` 在 `plugin-ui/src/vocab.ts`。
11. **`flushViewState()`**：design §7.6 补了落干 ViewState 的入口。
12. **meta 分片语义**：Cordis traceable service 会把 `this.ctx` 重绑到最外层调用者；ui 的 ViewState 用闭包钉住自己的 ctx。
13. **条件写的竞态窗口**：storage-fs 在服务层 read-check-write，Host 负责临时文件 + rename；单进程 v1 可接受。
14. **index 不是 FTS5**：当前只是 store 上的 Derived KV + 线性过滤；U7 已把索引整体后置。
15. **编辑器是 transient overlay**：挂在 `document.body`，不是 WorkspaceDoc 的节点；关闭即销毁，未保存改动直接丢弃。它不属于“固定区域”，但也不在设计 §6.4 的根级 overlay 容器里。
16. **block 拖拽路径**：从编辑器 block 列表用 pointer 拖到 `.skein-viewport`，直接发 `block.place` 命令，没有走 ui 的 DragPayload / `acceptsDrop` 管线；V3 只落到根 canvas，dock 嵌入 / note 内嵌入后置。
17. **block 短哈希**：用 FNV-1a 32-bit（8 hex），同步、稳定，只用于发现漂移，不是 block 身份。
18. **CodeMirror 同步打包**：editor 静态 import，dev bundle 超过 500 kB 警告；V4 可改成 open 时动态 import。
19. **迁移兼容子集只做了一部分**：`.obsidian/app.json` 只读 `newFileLocation` / `newFileFolderPath`；`community-plugins.json`、附件相对路径解析、`.canvas` 仍未接；wikilink 只用于索引，不生成嵌入节点。
20. **10k 预算的口径**：62ms 是 jsdom 里 doc → tree → 布局 → 可视 DOM 的完整 `applyDoc`；视口外节点不建 DOM，所以不是 10k 个 DOM 节点。拖拽预览 16ms 未单独基准。
21. **Tauri 只验证到 WSLg**：cargo check / test / build 通过，WSLg + proot 下窗口已打开；原生 Windows exe、vault 选择器、签名、安装包未验证。前端接 `@tauri-apps/api`，检测 `__TAURI_INTERNALS__`。
22. **core 静态检查的口径**：扫描前去掉注释与字符串，并排除 `.map()` 这类成员调用；字面 grep 会误报数组方法。
23. **index 开始被使用**：text 现在 inject `index`，把 note 文本与解析后的 wikilink 写成 Derived 条目。U7 的搜索 / GraphRAG 仍后置；这不是独立的索引插件。
24. **pack 独立性未验证**：没有在空目录安装已 pack 的包；CodeMirror 仍静态打包，dev bundle 有 >500 kB 警告。Tauri 前端构建已包含 `@tauri-apps/api` 动态导入。
25. **EntityRef.locator 泛化**：protocol 不再认识 block 定位；`BlockLocator` 由 text 定义并校验。这是为 core 静态检查做的类型下移。

## Windows 适配

目标：不依赖 WSLg，能在原生 Windows 上 `tauri build`。

- **打包入口**：`@tauri-apps/cli` 2.12.6 进 `packages/host`，`pnpm tauri build` / `pnpm tauri dev`；`tauri.windows.conf.json` 把 Windows 的 `bundle.targets` 收成 `["nsis"]`（`-setup.exe`，不依赖 VBSCRIPT 可选功能），要 MSI 时用 `--bundles msi`。
- **图标**：`tauri icon` 从 512×512 `icon.png` 生成 32/64/128/128@2x PNG、`icon.icns`、`icon.ico`（6 个尺寸），并在 `bundle.icon` 里显式列出。
- **构建命令**：`beforeDevCommand` / `beforeBuildCommand` 改成 `node ../../scripts/tauri-before.mjs ...`（Tauri 的 cwd 是 app 目录）。脚本先探测 `pnpm`，没有再退到 `corepack pnpm`，cwd 固定仓库根；Windows 的 `cmd` 和 WSL 都能跑，不依赖 `sh`，也不要求装 corepack。
- **capabilities**：新增 `src-tauri/capabilities/default.json`，`permissions: ["core:default"]`。此前没有 capability，`core:event` 的 `listen` 会被 Tauri 2 的 ACL 拒掉（应用自身的 `fs_*` / `store_*` 不在 ACL 里，所以读写能跑、事件流会静默失效）。
- **vault 默认路径**：去掉相对路径 `skein-vault`。Windows 用「文档」目录、其他平台用 home，逐个候选 `create_dir_all`，都失败才退到 app-data；`SKEIN_VAULT` 仍可覆盖。原来的相对路径在双击启动时会落到 exe 目录或 System32，权限不足时整个应用起不来。
- **VS 18 探测**：cc-rs 1.11.2 的 `find-msvc-tools` 认不出 VS 18 / MSVC 14.51，`CXX` 为空时找不到 `cl.exe`；只跑 `vcvars64.bat` 仍会失败，需要显式 `CC=cl.exe` / `CXX=cl.exe`。封装在 `scripts/tauri-windows.cmd`（vswhere → vcvars64 → 设 CC/CXX → `pnpm tauri build`）。
- **覆盖写**：`write_atomic` 不再「先删再 rename」（失败会丢原文件），改成 rename 失败时先把旧文件挪成 `.bak`、提交成功后删、失败回滚。

已验证（Linux/WSL）：`cargo check`、`cargo test`（3 passed）、`pnpm typecheck`、`pnpm test`（69 passed）、`tauri build --debug --no-bundle` 全程通过（含 beforeBuildCommand 和 capability 解析）。

未验证：原生 Windows 上的 `cargo build` / `tauri build` / 安装包 / 窗口与 WebView2 冒烟；`write_atomic` 在 Windows 上不是严格原子（有备份-回滚窗口，严格原子要 `MoveFileExW` / `ReplaceFile`）；未做代码签名。CI 草稿在 `.github/workflows/windows.yml`。

## UI 补全（2026-11-22）

- **block 放置**：编辑器里的 block 列表按实时文本解析，但 `block.place` 之前只看 `notes` 缓存里的 `source`，有未保存内容时必然报「块定位失效，未放置」。改成放置前若有 dirty 先 `save()`，失败则不放置并提示；md 仍只在用户编辑时变化。
- **文件重命名**：编辑器路径从 `<span>` 改成可点的按钮，点击变输入框；Enter 提交、Esc 取消、失焦提交。走既有 `note.rename`；只写文件名时补当前目录和 `.md`。重命名后编辑器路径、卡片路径都更新。
- **预览**：新增 `domain/markdown.ts`（转义优先、链接只放行 http/https/mailto/相对、wikilink 渲染成 span），编辑器加「预览 / 编辑」切换；`editor.preview` 设置控制默认打开预览。事件流测试覆盖 XSS 转义。
- **设置插件**：新增 `@skein/plugin-settings`（不是 app 壳里的弹窗）。服务 `ctx.settings` 提供 `get/set/section/sections/open/close`，值按自己的 fiber 分片写 app-data meta；别的插件注册分区与条目（text 注册 `editor.preview`，app 组装层注册 `debug.hud`）。命令 `settings.open` / `settings.close`；声明式控件支持 boolean / text / number / select，插件也可用 `control({ value, set })` 返回自己的 DOM。分区 id 与 item key 全局唯一，重复注册直接报错。
- **发布版调试信息**：HUD 只在 Vite dev 或 `?debug` 下显示，并且可以被 `debug.hud` 设置关掉；`<title>` 从 `Skein · V0` 改为 `Skein`。
- **连接**：`WorkspaceDoc.edges?: Edge[]`（`{ id, from, to }`），新增 `connect` / `disconnect` 两个 DocOp 与校验（自连、重复、悬空端点）；删除节点时同时清掉两端连接。UI 在 content layer 里加一个 SVG 图层画二次贝塞尔曲线；按住 Shift 从节点拖到另一个节点建立连接，点击连线删除。连接只进 `workspace.json`，不改 md。
- **测试**：新增事件流 harness（`packages/plugin-text/test/harness.ts`），用 pointerdown / pointermove / pointerup、wheel、键盘序列驱动真实 DOM；覆盖缩放中心、缩放后拖拽、平移后命中、Shift 连接与删除、dock 往返、编辑器开关、预览、放置、重命名、设置面板、shell 的 HUD / 新建 / 双击 / 快捷键。总计 101 个用例。

## 命令贡献点（2026-12-03）

- **命令带 UI 元数据**：`Commands.register(ref, handler, contribution?)`，贡献为 `{ label, icon?, placement?, order?, description? }`。`commands.contributions(placement?)` 只返回带元数据的命令，按 `order` 升序（默认 100，同值保持注册顺序）。命令仍只做 ref + handler，贡献是壳可选消费的呈现信息。
- **生命周期**：注册 / 注销广播 `commands/changed`。注销同时移除 handler 和按钮；注销函数按注册条目身份判断，旧的 dispose 不会误删同 ref 的新注册。贡献在注册时校验（label 非空、placement 非空、order 有限），坏贡献不进表。
- **顶栏**：`apps/dev` 的 topbar 变成空容器；shell 只做 `contributions('topbar')` → 建 button → `commands.run(ref)`，icon / label 一律用 `textContent`。settings 插件给 `settings.open` 注册「设置 ⚙」；text 给 `text.create` 注册「新建笔记 ＋」；HTML 里不再有写死的顶栏按钮。
- **测试**：新增 `packages/plugin-commands/test/commands.spec.ts`（贡献排序 / 过滤 / 注销 / 事件 / 校验）；shell 测试改为验证顶栏完全由贡献生成、第三方命令动态插入移除、settings 按钮来源与 reset 贡献。全量 `pnpm test` 111 passed、`pnpm typecheck` 通过。
- **边界**：这不是把 topbar 变成 doc 容器；topbar 仍是 dev 壳的固定 UI，`placement` 只是壳认识的贡献点名。真正的 Flowing UI 工具栏仍归种子 doc / dock。

## 概念连接与编辑器 UI（2026-12-03）

- **概念连接模型**：`Node` 增加可选的 `label` 内容面，和 `ref` / `children` 三者互斥；`type: 'link'` 的节点就是一个连接短语（例如「包含」）。新增 `setLabel` DocOp；`validate` 拒绝空 label 和多内容面。旧的无标签 `Edge { from, to }` 仍然合法，不需要 schema 迁移。
- **连接流程**：卡片右下角「连接」进入连接模式，点目标卡片后弹出连接短语输入；确认后 workspace 依次落 `概念 → link → 概念` 三条 doc 操作（link 节点 + 两条边）。`link` 节点上的「+」可以继续出边，所以一个连接短语可以分叉到多个概念；Shift+拖拽复用同一流程。连线加箭头、点击删除。新卡片会从视口中心向外找空位，避免叠在一起。
- **编辑器 UI**：右侧固定栏改成居中浮层（920×min(780,92vh)，backdrop 模糊 + 圆角 + 阴影）。头部是标题 / 路径 / 状态 + 编辑 / 预览分段 + 保存 / 关闭；正文是 CodeMirror（隐藏行号、760px 阅读宽度）或 Markdown 预览；底部 block 区改成可折叠抽屉，卡片改成网格。
- **预览**：预览内容包一层 `.skein-editor-prose`（68ch），标题和正文不再因为 `ch` 随字号变化而错位；补上外部同步时预览刷新。`Ctrl/Cmd+Shift+P` 切换编辑 / 预览。
- **测试**：新增/更新 `ui-events` 的「连接按钮 / 连接短语 / 从 link 节点继续出边」用例、`edges` 的 label 节点用例；编辑器事件流继续覆盖预览、默认预览、blocks、重命名与 Esc。全量 `pnpm test` **113 passed**、`pnpm typecheck` 通过。
- **已知边界**：焦点问题、层级 / 交叉连接分类、连接短语改名还没做；点线只删单条边，link 节点会留在 doc 里，后续可做整组删除。概念地图的层级仍由用户摆放，不自动排版（A3）。

## 开发者设置（2026-12-03）

- 顶栏的「重置 vault」移入设置：由 app 壳在 settings 里注册 `开发者` 分区（id `dev`），包含 `debug.hud`（显示开发者面板）和 `dev.reset`（自定义控件，仅在 debug 构建且有本地 host 时出现）。
- 顶栏现在只剩 `text.create` 与 `settings.open` 两个命令贡献；重置不再占顶栏，也不再注册 `app/reset` 命令。
- 测试：shell 测试断言顶栏只有两个按钮、设置的 `dev` 分区包含「显示开发者面板」与重置控件；点击重置走 `onReset`。

## 搜索插件与插件开关（2026-12-03）

- **搜索插件**：新增 `@skein/plugin-search`。只 inject `index` 与 `commands`，不 import 其它插件；`search.open` 带 `placement: 'topbar'` 注册，`Ctrl/Cmd+K` 打开弹层。空查询列出全部笔记，输入后按标题 / 路径 / 正文做简单排序；Enter 通过 `{ plugin: 'text', name: 'open' }` 打开笔记。包、bundle 条目、tsconfig、lockfile 都已接入，bundle 里是唯一 `required: false` 的插件。
- **插件开关**：`BundleEntry` 增加 `id / label / description / required`（`required` 默认 true）。boot 先装 required，再用 settings 的 `plugin.<id>` 读 optional 是否加载；`BootedApp.plugins` 返回 `{ id, label, description?, required, enabled }`。app 壳在设置里注册「插件」分区：可选插件是 boolean，核心插件显示「核心」锁定；描述明确「下次启动生效」。
- **框架验证结果**：搜索插件没有改 core，只加包 + bundle 条目 + 设置条目，说明「独立消费者 + 自己 UI + 命令贡献」这条路径是通的。friction 也很具体：当时 `IndexHit` 没有 links/title、`score` 不填；后续回迁时已补 links/title，score 仍由 provider 定义。index 是线性 KV 不是 FTS、没有快捷键 / 命令面板贡献点（`Ctrl+K` 由插件自己监听）、打开笔记靠 `text.open` 字符串引用、插件开关需要重启而不是运行时装卸。
- **测试**：新增 `packages/plugin-search/test/search.spec.ts`（topbar 贡献、Ctrl+K、空查询、正文/标题命中、Enter 打开、Esc/backdrop 关闭）；host 测试覆盖 `plugin.search` 关闭后搜索命令不再注册、重新开启后恢复；shell 测试覆盖插件分区的可选开关与核心锁定。全量 `pnpm test` **120 passed**、`pnpm typecheck` 通过。

## index 契约抽到核心能力扩展契约（2026-12-03）

- **落点**：`Index` / `IndexEntry` / `IndexHit` / `IndexQuery` 与 `ctx.index` 声明从 `@skein/protocol` 移到 types-only 的 `@skein/core-capability-contract`。`plugin-meta-sqlite` 实现该契约；`plugin-text` / `plugin-search` 只 type-only 依赖契约包，不依赖实现包。
- **字段**：`IndexEntry.title?`、`IndexHit.title?`、`IndexHit.links?` 补齐；`IndexService.query` 返回 title / links，`linkTo` 继续用于 backlinks。`score?` 保留为 provider-defined，线性实现暂时不填。
- **取舍**：多一个 types-only 包、多一层版本协调；换来的是 index provider 可替换、消费者不改。index 只是第一个能力，后续 storage / meta / commands / ui / workspace / settings 可按同一规则逐个迁入。
- **验证**：meta 测试覆盖 title / links / backlinks；text / search 的 type-only 依赖通过 typecheck + build。全量 `pnpm test` **120 passed**。

## UI 即容器（2026-12-03）

- **screen 层**：`WorkspaceDoc` 增加可选 `screenRoot`，与 world `root` 并存；`validate` 支持双根、拒绝两棵树重叠，`migrate` 给旧 `workspace.json` 补 `screen` + `desk-main`。screen 节点不进画布投影，只由 screen 层消费。
- **ScreenService**：`ctx.screen` 提供唯一 screen host、overlay 栈、Esc / focus trap、toast。搜索、设置、连接弹窗、灯箱、块拖影、toast 全部从 `document.body` 迁入；测试环境在 `ui.mount` 前会懒建唯一的 screen host，组件不再自己挂全局层。
- **editor desk**：`text` 插件新增 `EditorDesk`。desk 是 `screenRoot` 下的 `desk` 容器节点，tab 是 `editor` 视图节点（`type: 'editor'`，`ref: { type: 'note', id }`）。打开 = 创建 / 聚焦 editor，note 卡片不动；关闭 = 删视图，不删 note。tab 顺序 / desk placement 进 doc，active tab 进 Meta（`screen.state.active`）。desk 可拖、可缩放，布局是 Data。
- **编辑器**：旧 `NoteEditor`（body 上的居中 modal）删除。`EditorView` 只有写作表面，没有 backdrop / 全局 Esc；编辑 / 分栏 / 预览三档，autosave 900ms、`Mod-S` 手动保存、外部改动以 `addToHistory:false` 同步、冲突保留 buffer。
- **Markdown 管线**：`domain/markdown.ts` 换成 markdown-it + GFM 表格 / 任务 / 删除线 + footnote + KaTeX + 懒加载 Mermaid；`html:false`、链接白名单、自定义 wikilink / embed / callout / 图片。输出带 `data-line`，预览点击回源码行。任务 checkbox 带源码行号，点击写回 md。
- **Live Preview**：`editor/live-preview.ts` 用 ViewPlugin + Decoration：任务 checkbox、图片 widget、callout 行样式；表格跨行替换必须由 StateField 提供 block decoration（ViewPlugin 不允许 block / 换行替换）。光标进入元素即露出源码。
- **附件**：`AssetStore` 按 SHA-256 内容寻址写 `assets/<年-月>/<hash>.<ext>`，同内容去重；paste / drop 走 `domEventHandlers`，正文只留 md 链接；预览用 Blob URL，点图开 screen 灯箱。表格式 TSV 粘贴自动生成 GFM 表；表格内 Tab / Shift-Tab 跳单元格。
- **历史 / 草稿**：`HistoryStore` 在保存前把旧字节快照到 `history/<uuid>/<timestamp>-<hash8>.md`（一分钟节流，手动保存强制），保留 50 版 / 30 天；`history/` 被排除在 note 扫描外。`DraftStore` 每 5 秒把 dirty buffer 写 Meta，重开提示恢复。头部 ◷ 打开历史浮层，可查看 / 恢复。
- **多分栏**：`DeskManager` 管多个 desk 节点；头部 ◫ 把当前 desk 缩到左半、新 desk 放右半，两边各自有 tab 与 active 状态。拆栏是 doc 里的多一个 `desk` 节点，不是固定 splitter；`text.open` 默认落到最后聚焦的 desk，已有同一篇 editor 时聚焦原 desk 而不是复制视图。
- **测试**：新增 `screen-desk.spec.ts`（打开 / 关闭 / 双 tab / Esc / Live Preview 任务 / 预览元素 / 历史 / 搜索浮层 / 外部同步 undo / 图片粘贴 / TSV / 多分栏）、`assets-history.spec.ts`（内容寻址去重、历史 / 草稿）、`workspace/test/screen.spec.ts`（双根 / 迁移 / desk 可编辑）。全量 `pnpm test` **138 passed**，`pnpm typecheck` / `pnpm build`（含 Vite build）通过。
- **已知边界**：块级嵌入见下一节；Mermaid 是动态 import 的独立 chunk，首次渲染有加载延迟。

## 编辑器细节补全（2026-12-03）

- **callout 折叠**：`> [!type]+/-` 的 `-` 默认收起；渲染出 `.skein-md-callout-head`，点击 / Enter / Space 切换，`aria-expanded` 与 `data-folded` 同步。折叠态按 `noteId → type|title` 存 Meta（`editor.callout.folds`，text 插件分片），展开时删除覆盖项，回到源码默认。
- **块级嵌入**：`![[Note#^id]]` 按块末尾的 `^id` 匹配，匹配不到再退到 `parseBlocks` 的内部短哈希；渲染时去掉 `^id`，失效显示 `.skein-md-embed-block.is-missing` 占位。`![[Note#heading]]`、`![[Note]]`、图片嵌入不变；嵌入内容会递归 hydrate（图片 / 数学 / 任务）。
- **按需加载**：`markdown.ts` 不再静态 import KaTeX，数学先输出 `data-tex` 占位，hydrate 时 `import('katex')`；`editor/desk.ts` 用 `import('./view.js')` 懒加载 CodeMirror + KaTeX CSS。Vite build 后首屏 `index` 1.19 MB → 136 KB，`view`（CodeMirror）652 KB 与 `katex` 525 KB 都是异步 chunk。预览只加载自己那份 KaTeX（0.19），Mermaid 的内部 KaTeX（0.18）随它自己的 chunk 走，互不牵连。
- **测试**：`screen-desk.spec.ts` 增加 callout 默认折叠 / 点击 / 重开保留、块嵌入命中与失效、循环嵌入深度、数学 hydrate 五例。全量 `pnpm test` **143 passed**；`pnpm typecheck`、`pnpm build`、`pnpm --filter @skein/app-dev build` 通过。
- **已知边界**：块嵌入现在认块末尾 / 单独一行的 `^id`（含中文）与内部短哈希；嵌入的 callout 折叠 key 带来源笔记 id，和单独打开来源共享状态。Mermaid 仍是最大异步 chunk，改成滚到附近才下载。

## 真机视觉验收与修复（2026-12-03）

- **方法**：Playwright + Chromium Headless Shell 140 跑 `pnpm dev`，seed 一份包含任务 / 表格 / callout / 数学 / Mermaid / 图片 / 块嵌入 / 脚注的 vault；1440×900 与 760×820 两个视口，36 项几何 / 交互断言；axe-core WCAG 2.0/2.1 A/AA 扫描画布、编辑、预览、搜索、设置。结果 **36 passed、0 console error、axe 0 violations**；截图只保存在本地，未入库。
- **split 目标 desk**：新 desk 创建后 active 已写入，但搜索关闭会把焦点还给旧 desk 的 CM，`focusin` 把 active 抢回去；Ctrl-K 的 keydown 也会冒泡到旧 desk。改成只认 pointerdown / keydown，split 后把焦点移到新 desk（空 desk 自身可聚焦），第二篇才会落到新分栏。
- **空 desk / 窄屏**：多 desk 时空 desk 也显示提示；`< 900px` 时两张 desk 在渲染层上下堆叠（不改 doc 的 placement），放宽窗口回到用户摆的位置。
- **可见性修复**：历史面板补 `color`；Blocks 抽屉默认收起（正文从 371px 回到 527px）；seed desk 从 384px 加宽到 576px；搜索 / 设置 / Blocks 的低对比灰字统一提到 `#8b95a3`。
- **无障碍**：任务 checkbox 补 `aria-label`，CodeMirror content 补 `aria-label`；tabs 补 `role="tablist"`；关闭按钮从嵌套 button 改成非交互 span（Delete 关闭）；tab 支持 Enter/Space 激活。
- **块 id**：`^id` 正则从 `\w` 改成 Unicode 字母 / 数字，`^核心` 这种中文 id 也能嵌入；单独一行与行尾两种写法都归属上一块，不进入正文。
- **测试**：新增中文块 id 用例、空 desk / 双分栏断言。全量 `pnpm test` **148 passed**；`pnpm typecheck`、`pnpm build`、`pnpm --filter @skein/app-dev build` 通过。

## text / editor 拆包与视图自由度（2026-12-03）

- **拆包**：`@skein/plugin-text` 只留内容域：md codec、ids、index、assets、history、drafts、note/block 卡片、`notes` 能力。新增 `@skein/plugin-editor`：EditorView、Live Preview、desk/浮窗 surface、ViewPool、ViewHost。editor 通过 `@skein/plugin-text` 的 `NoteHost` 契约与 `ctx.notes` 取内容，不再 import `TextService`，也不直接碰 `storage`；读盘走 `NoteHost.readNote()`。
- **ViewPool**：editor 节点 id → EditorView 实例。tab、浮窗共用同一个实例；分离 / 收回 / 跨 desk 拖动只换父容器，undo、光标、dirty buffer 不重建。`DeskSurface` 只管 tab 条与挂载，`FloatSurface` 只管浮窗位置 / 缩放 / 拖拽，`ViewHost` 负责 doc → surfaces → pool 的增量 reconcile。
- **自由度**：头部 `⧉` 分离为浮窗 / 收回 desk；浮窗可拖、可缩放，placement 进 `workspace.json`；tab 可拖到另一个 desk，拖到空白生成该位置的浮窗；多浮窗用 z-index 排序，不搬 DOM（避免 pointerdown 搬元素吞掉按钮 click）。
- **窄屏**：多 desk 在 `< 900px` 时渲染层上下堆叠，不改 doc placement；宽屏回到用户摆的位置。
- **架构文档**：新增 [architecture.md](architecture.md)，记录包依赖、三类状态、内容面 / 视图面、ViewPool、screen 为什么还没进 UI Tree、已知债与 P1/P2 迁移顺序。
- **验证**：全量 `pnpm test` **150 passed**；`pnpm typecheck`、`pnpm build`、`pnpm --filter @skein/app-dev build` 通过（首屏 `index` 约 176 KB / gzip 54 KB，CodeMirror 仍是异步 chunk）。真机浏览器补跑 8 项浮窗 / 拖 tab 检查，并复跑 36 项布局验收与 axe：0 violations。
- **已知债**：同 note 多视图缺共享 `EditSession`；split 仍是两个 desk 而不是 desk 内 split 容器；同 desk tab 重排未做；通用 `registerView` 未抽；screen 树仍不是 UI role 树。详见架构文档 §7。

## 多视图 / split / 通用视图（2026-12-03）

- **共享 EditSession**：`plugin-editor/src/session.ts` 按 note UUID 持有 `EditorState`、baseHash、dirty、保存 / 草稿 / 外部同步。多个 `EditorView` 订阅同一个 state；任一视图输入，其余视图 `setState` 同步，undo / dirty / 自动保存只有一份。`ViewPool` 按 note 建 session，按 editor 节点建视图；`⎘` 复制视图不复制 buffer。
- **同 desk tab 重排**：`move-editor` 命令与 tab 拖拽共用 `{ id, parent, index }`；同 desk 内按 tab 中心线算插入位置，跨 desk 换父，拖到空白变浮窗。
- **desk 内 split**：新增 `split` / `pane` 节点。desk 的 children 可以是视图（旧布局）或一个 `split`；split 的 children 是 pane，每个 pane 有自己的 tab 条。`▥` 把当前 desk 拆成两个 pane，已有 tab 留在左 pane，搜索打开的新笔记落到右 pane；splitter 比例写 `node.state.split.ratio`。
- **通用视图**：`@skein/plugin-editor` 提供 `ctx.views.register({ type, create })`；desk / pane / 浮窗只认 `ViewHandle`（element / title / focus / flush / dispose），不再只认 editor。`text.open-view` 用 `{ type, label }` 把任意注册视图放进 pane；测试注册了一个 `probe` 视图验证 tab / 关闭 / dispose。
- **验证**：全量 `pnpm test` **159 passed**；`pnpm typecheck`、`pnpm build`、Vite build 通过。真机浏览器补验「复制视图共享 buffer / 自动保存」「split-pane 两 pane / 第二篇落右 pane」，无 console 错误。
- **toolbar note 可回拖（完成）**：note 变成 toolbar shortcut 后也走 `bindCommandDrag`，可以再拖回画布；`moveCommandToCanvas` 按 note 给 240×150，command 给 150×40。真机验证 note 进 toolbar 后按钮变 `A`，再拖回画布恢复 2 张 card、toolbar 回到 3 个命令按钮。
- **toolbar 落点修正（完成）**：note 拖到 topbar 不再消失，按 `shortcut` 渲染成按钮，点击打开笔记；link 等非 command/note 节点不再接受 toolbar 落点，已在 toolbar 里的非法子节点会由 ViewHost 移回画布 root。真机验证 note 卡变 toolbar 按钮、link 拖到 topbar 仍留在画布。
- **独立 DragService（完成）**：`plugin-ui/src/drag.ts` 提供 `ctx.drag`，统一 pointer threshold / capture / move / up / cancel / cleanup；payload 用 protocol 的 `DragPayload`（含 tab / connect / resize）。ScreenRenderer 的 tab 拖拽与 ViewHost 的 command 拖拽已迁进 `ctx.drag`；desk/float resize 与 world node drag 仍在各自模块，后续可继续迁。
- **command 卡片 / 回拖 / 连接反馈（完成）**：command 节点在画布上可点击（键盘 detail=0 走 click，鼠标 pointerup 走 activate）；拖回 topbar 由 UiService 检测 `[data-toolbar]` 后发 `ui/move-intent`；连接拖拽加 `skein-connect-badge`、目标高亮、目标吸附和「松开建立连接」文案；新增 command 卡片点击回归测试（160 tests）。
- **无右键菜单（完成）**：删掉 `apps/dev` 的隐藏 topbar 兼容层，shell 测试改为查 `.skein-topbar` 的 command 节点。tab 只靠拖动：同 pane 内 reorder、到边缘 split、出 desk float、Alt/⌘ duplicate；command 节点靠拖动：在 toolbar 内 reorder、拖到画布 move 成 command 卡片。所有 split/float/duplicate/连接都不再提供右键菜单，也不靠隐藏的上下文菜单。没有抽独立 `DragService`：共享的是 `TabDrop` / `DropMode` 语义和 DocOp 提交，而不是一个中心类。
- **design v3 / 直接操作重构（完成）**：`docs/design.md` §6.2 补 `screen/toolbar/panel/stack/split/view` 角色与 accept；§6.3 把拖拽统一成 `DragPayload` + `DropZone`（move/entity/text/file/command/tab/connect/resize），补布局落点矩阵；§13 删掉“顶栏是固定壳”，改成 screen 下的 toolbar dock；§14 把连接主路径改成 port 拖线，按钮/Shift 降级 fallback。代码侧：tab 拖拽按落点产生 `TabDrop`（reorder / split-left/right/up/down / float / duplicate），`splitTab` / `duplicateTab` 落成 DocOp；卡片 port 用 `beginConnectDrag` 直接拉线，删掉「连接」按钮；编辑器 header 的 `◫ ▥ ⎘ ⧉` 全部删除；shell 把 topbar 贡献 materialize 成 screen toolbar 下的 `command` 节点，按钮可拖动重排，旧 topbar 只作为隐藏兼容层。160 tests、36 项验收、axe 0 全绿。
- **desk 内部全部走 ScreenRenderer（goal 完成）**：直开 desk 也由 renderer 的 `panel` role 渲染 tab 条；`DeskSurface` 只保留 panel shell（placement / 拖动 / 缩放 / active / Esc），`PaneSurface` / `SplitSurface` 已删除。screen 路径只剩 `UiService.screenTreeRoot()` → `ScreenRenderer`；ViewHost 只做 pool / 命令 / active 协调，不再拥有 desk 内部 DOM。`panel` / `stack` / `split` / `view` 全部 role 化，inactive tab 的 editor 元素自动 hidden。159 tests、36 项验收、6 项 split/多视图、axe 0 全绿。
- **split / pane 已走 ScreenRenderer**：`desk` 在有 `split` 时把 `bodyElement` 作为 `childHost` 交给 ScreenRenderer；`split` 由 renderer 的 flex 容器渲染，`pane` 由 renderer 的 stack tab 渲染，editor 作为 view leaf 直接挂进 pane body。`PaneSurface` / `SplitSurface` 已删除。`split-pane` / active / close 仍通过 `text.*` 命令和 Meta；测试 159 全过，真机 6 项 split / 多视图断言通过。直开 desk（无 split）仍由 DeskSurface 的 tab 条渲染，下一步收敛。
- **stack tab 交互（下一步的第 1 块）**：`ScreenRenderer` 的 stack tab 现在支持 `active` / `onActivate` / `onClose` 回调，渲染 active / aria-selected / dirty dot / close；测试覆盖 active=B、点 A 回调、关 B 回调。它还没接到 app 的 pane（desk 仍是 opaque island）。
- **stack tab role renderer（下一步的第 1 块）**：`ScreenRenderer` 的 `stack` role 现在会创建 `.skein-pane` + `.skein-desk-head` + `.skein-desk-tabs` + `.skein-desk-body`，子视图按 `ScreenLeafHandle.title` 生成 tab，增删子节点只更新 tab 条；测试验证两个 tab、删一个节点后 tab 变 1 且 leaf dispose。它还没接到 app 的 pane（desk 仍是 opaque island）。
- **screen role renderer 接线（#5 完成）**：`UiService.mountScreen(host, mount)` 用 `ScreenRenderer` 消费 `screenTreeRoot()`；ViewHost 不再自己 append desk / 浮窗，而是 `mount` 返回已有 `DeskSurface` / `FloatSurface` 的 element。`ScreenRenderer` 按 node id 复用，只更新 placement / orientation / 子节点差异；`UiService.applyDoc` 同时重投影并 `screenRenderer.apply`。jsdom 验证 desk 元素跨 placement apply 复用、CodeMirror 不重建；真机 36 项验收、6 项多视图 / split 断言、axe 0 全部通过。desk 内部（split / pane / tab）仍是 opaque island：role 已投影，DOM 仍由 PaneSurface / SplitSurface 管理，后续可继续拆。
- **screen 增量 renderer**：`plugin-ui/src/screen-renderer.ts` 按 node id 复用 element，只更新 panel placement / split orientation / 子节点差异；叶子交给 `mountLeaf`，节点消失时调用 leaf.dispose。jsdom 验证「同一 desk element 复用、只改 style」「叶子消失 dispose 一次」。
- **screen 投影（#5 第 1 步）**：`plugin-ui/src/tree.ts` 增加 `projectFrom(doc, rootId, rootRole, …)`；`UiService.applyDoc` 现在同时投影 world 与 screen，`screenTreeRoot()` 返回 `screen` → `panel` → `split` → `stack` → `view` 的 role 树。screen 结构角色已注册进 `Registry`，并有投影测试。渲染仍由 ViewHost surface 负责；下一步把 role adapter 接到 `screenTreeRoot()`，做增量 reconcile。

## UI 刷新（2026-12-11）

- **外观插件**：新增 `@skein/plugin-appearance`（`packages/plugin-appearance`），注册「外观」设置分区，负责主题 / 界面字体 / 正文字体 / 正文字号。主题通过 `<html data-skein-theme>` + `--skein-*` token 生效；其它插件只消费 token，不判断深浅色。跟随系统用 `matchMedia` 监听；字体只改 CSS 变量。默认 bundle 里它是 required 核心插件。
- **token 收敛**：`plugin-ui`（画布 / 连接）、`plugin-text`（卡片）、`plugin-editor`（desk / 浮窗 / 编辑器 / Live Preview / 预览 / 历史 / 灯箱）、`plugin-search`、`plugin-settings`、screen 层与命令卡片都改成 token；画布网格从线阵改成点阵，颜色从 CSS var 读取。
- **排版**：编辑区与预览改 16px 正文字体、1.7 行高、720px 可读行宽；Live Preview 把 code / math / quote / table / media / footnote 定义整块替换成 `renderMarkdown` + `hydrateMarkdown` 的预览，标题 / 列表 / 行内强调 / 公式 / 链接 / 脚注上标按行级 decoration 渲染，光标进入块或行时露源码；Blocks 抽屉改为 `⋯` 菜单打开，不再常驻底部；设置面板改双栏。
- **停靠**：`desk.state.panel.dock = { edge, size }`；tab / desk 标题栏 / 浮窗标题栏拖到屏幕左、右、下边缘时出现 `.skein-dock-preview`，松手进入停靠面板。同边已有面板时并成 tab；内侧手柄改 size；拖回画布清 dock、写 placement。右侧停靠从 56px 开始避开顶栏；`TabDropMode` 增加 `dock-left/right/bottom`，`text.dock` 命令可用。
- **开场**：`apps/dev/index.html` 的 `#intro` 用 CSS mask + `@property --intro-r` 从中心圆展开桌面；`main.ts` 在首帧后播放，`prefers-reduced-motion` / `navigator.webdriver` / `?no-intro` 跳过；只在整页加载出现一次。
- **验证**：`pnpm test` 29 个文件 / 179 用例；`pnpm typecheck`、`pnpm build`；Playwright 1440×900 / 760×820；axe WCAG 2.0/2.1 A/AA 深浅两套主题 0 violations。
- **笔记形态**：`(note, card)` 保持一个 role，`node.state.card.form` 支持 `card / compact / node / sticky / folder / preview / cover`；`measure` 按形态取尺寸，`text.form` 命令与右上角循环按钮切换，placement 同步、md 不变；4 个测试。见 [note-forms.md](note-forms.md)。
- **删除笔记**：`text.delete` 先确认，再删 md、ids、画布引用（卡片/视图/block）、历史、草稿与索引；编辑器打开时删除不会把文件写回。卡片 footer 与编辑器菜单共用同一命令。3 个测试。见 [note-delete.md](note-delete.md)。
- **国际化**：`@skein/plugin-i18n` 提供 `ctx.i18n`、中文/英文词典、语言设置与 DOM chrome 适配；默认中文，设置可跟随系统；不翻译正文/标题/路径/搜索命中。3 个测试。见 [i18n.md](i18n.md)。

## v1 之后（不进本轮）

1. 在原生 Windows / 有系统 WebKitGTK 的桌面跑 `cargo run` / `tauri dev`，验证窗口、fs 原子写、SQLite store、notify watch（WSLg 已做过窗口冒烟）。
2. pack 每个包并在空目录安装，补 CI；把 editor 测试迁到 `plugin-editor/test`。
3. 同 note 多视图共享 `EditSession`；通用 `registerView`；desk 内 split 容器；同 desk tab 重排。
4. UI 增量 reconcile，把 screenRoot 接进 UI Tree；topbar / HUD 变成 screen 节点。
5. block 结构化编辑、附件相对路径解析、`community-plugins.json` 缺插件提示、`.canvas` 只读导入。
6. undo / history：消费 storage 的 `operation` 分组。
7. 10k 拖拽预览 16ms 基准、远程缓存、多窗口。

## 六项修复（2026-12-14）

- **搜索入口**：`DragService` 不再在 pointerdown 就 `setPointerCapture`，改成越过阈值才捕获，顶栏按钮在部分 WebView 里不再出现「拖得动、点不开」；搜索面板保持 `Ctrl/Cmd+K` 与顶栏按钮双入口，并补顶栏点击回归测试。工具条现在按当前命令贡献做投影，停用可选搜索插件重启后会清掉旧搜索按钮，不再留下点了没反应的死按钮。
- **手机顶栏拖动**：顶栏按钮加 `touch-action: none`；用 Chromium CDP touch 序列验证从右上角按钮拖到画布可生成 command 节点，同时轻点搜索仍能打开面板。
- **搜索 UI**：搜索框改成更轻的浮层（`--skein-bg-veil`、大圆角、居中顶部），空查询只显示标题 / 路径，有查询时才显示摘要；补齐阴影、间距、移动端高度与 reduced-motion。
- **编辑面收敛**：删掉编辑 / 分栏 / 预览切换条、`editor.mode` / `editor.preview` 设置和整页预览 DOM。CodeMirror + Live Preview 就是唯一写作面；表格 widget 补 `cm-lp-table` 横向滚动容器，图片点击增加灯箱 hook。
- **多仓库**：新增 Host `VaultHost` 原语与 app 层 `VaultManager` / 仓库面板。浏览器多仓库用独立 localStorage 前缀；Tauri 每个仓库独立目录、meta SQLite 与 watcher，切换时先 `app.dispose()` flush 当前 Cordis root，再以新 Host 重新 boot。详见 [多仓库](multi-vault.md)。
- **默认节点形态**：`note.defaultForm` 设置默认 `card`，`createNote` 与首次铺卡显式按设置写形态；节点 / 紧凑形态的角标按钮在指针设备上 hover / focus 才出现，连接短语标签降低对比度与操作噪声。演示 vault 继续保留概念节点作为概念地图展示。
- **测试**：新增仓库管理 2、仓库面板 1、默认形态 1、顶栏搜索打开 1、停用搜索后清掉死按钮 1；全量 188 tests、`pnpm typecheck`、`cargo test` 通过。


## 视图与整理（2026-12-14）

设计计划见 [视图与整理](organize-views.md)。目标是把左上角收纳槽的机制推广到视图、排序与整理，同时保持干净、逐步披露与 Flowing：不增加固定侧栏，不把视图选择写进 repo，不默认自动排版。

- **非破坏性视图**：`ViewState.view`（Meta）支持 `canvas | list`；`UI.view() / setView()` 切换投影，不写 `workspace.json`。列表在运行时从 world 树收集内容叶节点，构造临时投影文档，按单列居中阅读；原 placement、`state.card.form`、ref 与正文不动。相机、滚动位置在视图切换与文档重绘后保留。
- **行 / 紧凑角色**：新增 `row` 角色与 `list` 容器角色。笔记、block、连接短语各自注册 row；block、连接短语补齐 shortcut。列表不是第八种卡片形态，不覆盖 `state.card.form`。列表点击打开笔记，双击不新建；模式切换后滚轮归列表滚动。
- **收纳槽**：沿用 `dock` 容器。`organize.stow / unstow` 把内容叶节点移入 / 移出第一个 dock，保留 placement 与形态；没有 dock 时创建。列表行的 hover 操作调用这两个命令；拖进 / 拖出仍是主路径。连接短语与 block 也能以紧凑 chip 收进槽。
- **显式整理**：新 `@skein/plugin-organize` 的顶栏「视图」面板提供「整理画布」：按当前阅读顺序（y 再 x）做书架式排布，避开未参与的节点，不改父级 / 内容 / 形态 / 连接；整理前把位置快照写入 Meta，可在面板里「撤销上次整理」。整理面板只在需要时打开，不自动运行。
- **节点 / 卡片机制**：列表行是只读紧凑角色，不承担画布形态切换；短标题概念节点、预览、封面等形态在切回画布后原样存在。列表行与顶栏「视图」都纳入 i18n，同时把 `.skein-row-title/path/excerpt` 排除，避免把用户标题当 chrome 翻译。
- **停靠布局修复**：侧边停靠高度扣除底部停靠，右下角不再互相覆盖；从停靠面板拖标题栏到另一条边会重停靠，不再先变成浮窗；拖离边缘的浮窗高度不再沿用停靠时的整屏高度；停靠宽高不再被普通面板的 280 最小宽撑大；点击标题栏 / 手柄但不拖动不再写 placement。空停靠槽继续保留，供浮窗收回原槽；多 desk 并存时也不会露出空提示。
- **边界**：列表当前一次性渲染全部内容叶节点，10k 级列表的虚拟化未做；整理仍按节点逐个 `setPlacement` 落盘，超大画布需要批量操作。
- **验证**：33 个测试文件 / 195 用例；`pnpm typecheck`。新增 `packages/plugin-organize/test/organize.spec.ts`（视图往返与文档不变、列表角色、收纳保留形态、整理顺序 / 不重叠 / 撤销、滚动保持）；`screen-desk.spec.ts` 新增侧边 / 底部停靠不重叠；shell 新增列表双击不新建。真实 Chromium 1440×900 验证列表滚动、行打开、整理后 0 重叠、停靠边缘几何、重新停靠与浮窗尺寸；axe WCAG AA 深浅主题画布 / 面板 / 列表均 0 violations。


## 扩展插件与交互（2026-12-15）

这一轮把原设计里明确后置的 AI、PDF、宏和状态栏做成了可选插件；同时修了关系节点和 Markdown 代码块两个高频缺口。

### 关系节点

- **直接插入**：连接不再打开表单 modal。`ui/connect-intent` 落默认短语「关系」；workspace 在两条边都落完后发 `ui/label-edit`，ui 把关系节点内容替换成 input，聚焦并 `select()` 原文。Enter / blur 提交，Esc 取消；提交只发 `ui/label-intent`，label 的合法性仍由 `setLabel` 校验。
- **后续编辑**：关系节点的 `dblclick` 调同一个 `editLabel()`；旧 modal 的 DOM 不再创建。
- **形态**：`node.state.link.form` 支持 `pill / tag / card`，`◈` 按钮循环切换；每次切换同步 placement，不写 md。`workspace.link.form` / `workspace.link.label` 命令供自动化。
- **实现细节**：`UiService` 增加 `editLabel`、`cycleLinkForm`、`registerScreenType`；`ui/label-edit` / `ui/label-intent` / `ui/link-form-intent` 加入 `Events` 声明。`UiService.render` 前先摘掉正在编辑的 input 监听器，避免 doc 重绘触发 blur 二次写入。

### Markdown 代码块

- 围栏代码块变成 `.skein-md-code` 容器：语言标签 + 复制按钮 + `<pre><code>`；源码保留在 `data-code`。
- 新依赖 `highlight.js`（common 语言集），只在 `hydrateMarkdown` 时动态 import；没有语言 / 不认识的语言保持 escape 后的等宽源码。
- 复制优先 Clipboard API，失败时退回临时 textarea + `execCommand`；按钮在 1.4 秒后恢复。
- 代码 token 色彩使用 `--skein-*`，深浅主题一致；Live Preview、嵌入、导出预览共用同一条管线。

### AI 助手

- 新包 `@skein/plugin-ai`：`ctx.ai` 提供 `config / getApiKey / setApiKey / clearApiKey / registerTool / tools / toolCount / chat / callTool / mcpServers / addMcpServer / removeMcpServer / refreshMcp / mcpErrors / mcpToolCount`。
- `ai.baseUrl` / `ai.model` 走设置；API Key 只在 Meta 的 `ai.apiKey`，设置界面只回显「已保存 / 未配置」。
- Tool Use 是标准 OpenAI Chat Completions 的 `tool_calls` 循环；每一步 CLI 可看到 `tool-call / tool-result / tool-error` 事件。内置 `notebook_list/read/search/create` 四个工具通过可选注入 `notes` 注册。
- MCP 只做 Streamable HTTP（2025-03-26）：initialize → notifications/initialized → tools/list → tools/call；支持 JSON 或 SSE 响应、session id、Bearer header；工具名 `mcp__server__tool` 进入同一工具表。
- 对话面板：右侧抽屉、会话内历史、工具 trace、停止 / 清空、MCP 管理与设置入口。MCP 管理面板可在设置和对话面板打开。

### 状态栏与伴侣插件

- `ScreenRenderer` 新增 `statusbar` / `status` role；`ScreenRenderer.reconcile` 修复「首次挂载的容器节点不立刻 render children」，否则启动时已有的状态项要等下一次 apply 才出现。
- `@skein/plugin-status` 把状态栏落成 `statusbar` screen 节点，状态项是 `status` 子节点；贡献者通过 `ctx.status.register` 提供 renderer，插件可 `ctx.status` 可选注入。内置时间、笔记数。
- `status.installed` 记住用户删掉状态栏的选择；`status.install/remove` 与设置里的「重新安装」是对称入口。
- `@skein/plugin-todos`：`.skein/todos.json`，面板支持添加 / 勾选 / 过滤 / 删除；状态项显示未完成 / 今天 / 过期。
- `@skein/plugin-schedule`：`.skein/schedule.json`，面板显示即将到来 / 全部；状态项显示下一项日程并在一小时内提示。
- TODO / 日程的 Data 都在 vault；状态贡献是可选的，状态栏插件停用后它们仍能独立启动。

### PDF 与导出

- `@skein/plugin-pdf`：`library/<hash>-<name>.pdf` + `.skein/pdfs.json`；字段 title / authors / year / doi / tags / path / hash / noteId。导入时按 SHA-256 去重，并放一张 `pdf` 画布卡片。
- 库面板支持搜索、批量导入、二次确认删除、元数据编辑；阅读器在 screen overlay 里用 Blob URL + iframe 交给 WebView 的 PDF 实现，提供新窗口和新建笔记。
- 新增 `NoteHost.create`，PDF / 宏都通过它新建笔记；PDF 的文献笔记预填作者 / 年份 / DOI / 标签 / 文件路径和「摘要 / 笔记」模板。
- `@skein/plugin-export-pdf`：解析当前活跃 editor 的 note id；renderMarkdown + hydrateMarkdown 预览；图片转 data URL；打印 iframe 复制当前样式表并加 `@page` / 打印 CSS；A4 / Letter 设置。
- 当前是 print-to-PDF，PDF 文件由系统「另存为 PDF」保存，不会自己写 `*.pdf`。

### 宏

- 新包 `@skein/plugin-macro`。`macro` 是带 label 的叶子节点，`state.macro.steps` 是有序步骤：`command` 或 `note`。
- 命令步骤运行任意注册命令；笔记步骤用 Markdown 模板调 `ctx.notes.create`，支持 `{{date}} / {{time}} / {{datetime}} / {{title}}`。
- 克隆：`macro.clone` 深拷贝命令 / 宏的 ref 与 state，偏移 28px；命令卡新增 `⧉` 克隆按钮，仅在 macro 插件提供 clone 命令时渲染。宏卡也有运行 / 克隆按钮。
- 模板：`.skein/macros.json` 保存步骤与说明；同名模板覆盖；`macro.from-template` 按模板新建宏节点。
- 面板：功能节点列表、插件命令「放到画布」、宏模板；编辑器支持步骤增删 / 排序、命令参数 JSON、笔记模板。
- 宏递归用 running set 保护；失败时停止并 toast。所有步骤都是真实 doc / vault 操作，没有沙箱。

### 验证

- `pnpm typecheck`、`pnpm build`（tsc -b）、`pnpm --filter @skein/app-dev build` 通过；Vite 产出的主入口 `index` 约 522 KB（gzip 约 144 KB），因为可选新插件目前仍静态装配；CodeMirror / KaTeX / highlight.js / Mermaid 等仍在异步 chunk。
- `pnpm test`：40 个文件 / 211 用例。新增 `plugin-ai`（4）、`plugin-status`（3）、`plugin-todos`（1）、`plugin-schedule`（1）、`plugin-pdf`（1）、`plugin-export-pdf`（2）、`plugin-macro`（2）测试；`plugin-text/test/markdown.spec.ts` 增加代码块高亮；`ui-events.spec.ts` 增加直接插入 / 聚焦 / 形态切换；shell 顶栏断言更新为包含新贡献。
- 没有 Chromium 实机环境可跑新的视觉验收；本轮以 jsdom 事件流、真实 Vite build 和 TypeScript 项目构建验证为主。

### 已知边界

- AI 没有流式输出、没有逐次工具确认；MCP 只有 Streamable HTTP，没有 stdio。
- PDF 阅读器依赖 WebView 原生 PDF；没有页面级批注 / 文本提取；导出是系统打印到 PDF，不是生成 PDF 文件。
- 状态栏固定在底部，没有拖动 reposition；只有删除 / 重装 / 隐藏。
- 宏没有条件分支、用户输入变量或事务回滚。
- 关系节点的形态只有 pill / tag / card 三种。


## 外部软件入口（2026-12-18）

- 新包 `@skein/plugin-entry`。`entry` 是带 label 的叶子节点，标题在 `node.label`，动作在 `state.entry.action`；支持 card / row / shortcut 三种角色，可以像 note 一样被拖动、连接、进顶栏。
- 新服务 `ctx.entries`：`add / update / remove / open / list / get / registerProvider / providers`。provider 表按 `kind` 注册；内置 `url`，把地址校验后交给宿主打开。
- URL 规则：http(s)、mailto、tel、`app://` 形式的自定义协议；无协议补 `https://`；拒绝 javascript / data / vbscript / file / blob / about / chrome / view-source。
- 顶栏「入口」面板：8 个常用软件、自定义名称 / 图标 / 地址 / 说明、已有入口的打开 / 编辑 / 移除；入口节点被拖进顶栏后成为 shortcut。
- Tauri 端新增 `open_external` 命令（`open` crate），JS 与 Rust 两侧都拦脚本协议；浏览器 harness 用新标签页打开 http(s)，自定义协议给出桌面端提示。
- 验证：`packages/plugin-entry/test/entry.spec.ts` 覆盖节点落盘、面板预设、编辑、provider 注册 / 注销与地址校验；shell 顶栏断言加入 `entry/panel`。新增 JS 依赖 `@tauri-apps/api`。
- 边界：不嵌入外部窗口；浏览器 harness 不能唤起自定义协议；MCP 工具仍是 AI 侧 Tool Use，成为入口需要另注册 provider。

## 节点协议内核（2026-12-18，迁移进行中）

- 目标见 [节点、插件与阐释协议](node-protocol.md)；旧模型尚未迁移完。
- `@skein/protocol` 新增 target types：`NodeRecord { id, owner, data }`、`PluginId`、`NodeData`；未替换 legacy `Node`。
- 新必需核心插件 `@skein/plugin-protocols`，在默认 bundle 的 commands 之后，标记为 required：
  - `ctx.protocols`：`registerOwner`（插件自己把 node 路由到 protocol）、`registerProtocol`（协议声明 `roles`）、`resolve(node)`、`interpret(node, role)`；所有 owner 路由在启动时重建，不落节点。
  - `ctx.nodes`：内存 node store；`spawn` 绑定 owner，`update/remove` 校验 owner；尚未接 workspace 持久化/UI。
  - 测试：`packages/plugin-protocols/test/protocols.spec.ts` 7 个用例；全量 48 个文件 / 249 用例通过；`pnpm typecheck`、`pnpm build`、Vite build 通过。
- 下一步：Live Preview / 分栏编辑器继续按协议迁回，并清理旧 Node/UI 模型。

## Cordis 执行与插件可选化（2026-12-19）

先不继续加功能，先把 Cordis 的执行语义与 的“核心插件”清单收回。

- **Cordis 语义**：`inject` 是硬依赖，没有 optional 语法；缺服务时插件停在 `PENDING`，`apply` 不执行，`await fiber` 仍会 resolve。启动必须验收 `fiber.state === ACTIVE`。详见 [Cordis 执行语义](cordis.md)。
- **boot 验收**：全部 required / enabled optional 装完后统一 await 并检查 fiber 状态；enabled 但未激活会报 `插件未激活：<id>`，列出 `inject`。可选伴侣继续用 `ctx.inject([...], sub)`，不阻塞父插件；TODO / 日程的 status 摘要和标签 / 入口的创建 UI 都是这个模式。
- **非核心插件**：`bundle` 从 23 required / 5 optional 变为 15 required / 13 optional；把命令面板、帮助、标签、入口、搜索、视图与整理、状态栏、导出 PDF 改为 `required: false`。
- **入口去耦合**：标签与入口的顶栏创建命令和表单从 `apps/dev/src/main.ts` 移回各自插件；dev 入口不再访问 `ctx.labels` / `ctx.entryNodes`。创建命令只在 `commands` + `workbench` 可用时通过 `ctx.inject` 挂载；协议本体不依赖这两个伴侣。
- **数据不随插件消失**：停用 label / entry 后节点仍留在 `.skein/nodes.json`，协议解析为 null，workbench 显示未解释占位；状态栏停用后 todos / schedule 仍启动。
- **验证**：新增 `packages/host/test/boot.spec.ts`（Cordis 缺依赖与可选子 fiber）、`apps/dev/test/skein-pluggable.spec.ts`（八插件 optional / 一起停用 / 节点占位 / 创建 UI）；全量 65 文件 / 306 用例，`pnpm typecheck`、`pnpm build` 通过。真实 Chromium 中八个插件全部停用后仍有 15 个核心，topbar 无对应按钮、statusbar 不渲染、todos / schedule 服务仍在，控制台无错误。
- **边界**：这一轮只收回插件边界。顶栏 / 状态栏仍由壳固定挂载，收纳槽仍是 workbench 内的 fixed div，任务栏表面尚未节点化；这些是下一轮的 Flowing UI 架构债，不用“旧版界面 也有”作为保留理由。

## 插件热插拔与收纳槽 pill 归位（2026-12-19）

- **热插拔**：`plugin.<id>` settings 变化不再等下次启动；host 立即 `fiber.dispose()` / `ctx.use()`，同 id 串行化。boot 仍做 ACTIVE 验收。新增 `plugins/changed` / `protocols/changed` 事件。
- **插件生命周期清理**：label / entry / status / pdf / macro 的 owner / 协议注册改为 effect；AI / PDF / macro / export / entry 的浮层关闭；legacy search 的命令注册补 effect；AI / 旧状态栏接热加载后的后续初始化。
- **收纳槽 pill 归位**：workbench 移除 `.skein-workbench-stow`、计数、拖拽收纳和内置 surface；新增 `registerSurface(surface)` 扩展点。`organize` 通过 surface 自己挂收纳槽 pill、计数和 onDrop；workbench 不装 organize 时没有这块界面，热拔掉 organize 时它立即消失，重装恢复。列表里的 hidden 分组 / 行内收纳操作仍在 workbench。
- **协议变化**：`ctx.protocols` 注册 / 注销发 `protocols/changed`；workbench 监听后对节点重新调用协议解释。label 热拔掉后既有卡片立即变成未解释占位，热插回恢复，不删除节点。
- **验证**：13 个可选插件热插拔测试；workbench / organize surface 归属测试；legacy search / status 热插拔测试；全量 65 文件 / 311 用例，typecheck、tsc -b 通过。
- **边界**：workbench 列表仍把 `hidden` 项分成「收纳槽」并带行内收纳 / 取出按钮；这是下一轮要继续判断是否归 `organize` 的 UI。顶栏 / 状态栏仍是壳固定挂载，任务栏表面尚未节点化。


## 舞台与 surface role（2026-12-19）

- 新增核心插件 `@skein/plugin-stage`（required）。`stage-main` 节点拥有 `items` 引用，按 `fill / anchor / box` + `order` 管理表面；节点被删除时 item 回收，插件停用但节点仍在时保留为未解释占位。应用壳只挂 stage 与 screen；`#topbar` / `toolbar.mount()` / `workbench.mount()` / `DeskSurface` 直挂在 入口退场。
- 协议 role 新增有状态表面通道：`mount(node, context)` 返回 `{ focus?, update?, destroy? }`；`surface` 元数据声明默认落位、层序、能力与 `applies` 过滤。workbench（order 10 / fill）、editor desk（order 20 / fill）、toolbar（order 100 / top-right）实现 `surface` role；toolbar 的 topbar 节点与 command 节点用 `applies` 区分。轻量 card / row / shortcut 继续用 `render`。
- `BundleEntry.defaultEnabled`；`bundle` 的 13 个可选插件全部默认关闭，设置里仍可热开启。`bundle` 现在 16 required / 13 optional；`bundle` / `?legacy` 不变。
- 新增 `nodes/changed` 事件（spawn / update / remove），stage 与引用清理按它增量响应；舞台先连接 wrapper 再 mount，避免 toolbar 以其 root 是否 connected 判断挂载。
- 核心 bug / 耦合：`note` 不再反向 `ctx.inject(['editor'])`，打开 / 关闭改走 `text.open` / `text.close` 命令；`note.delete` 不再硬编码清理 `block` / `relation` 节点，由各自插件监听节点删除清理；`workbench.reconcileNodes()` 用持久化 `seen` 只接纳新节点，启动不再把所有未放置 note 重新灌回。
- 验证：新增 `packages/plugin-stage/test/stage.spec.ts`（种子 / surface 挂载 / toolbar 真实命令 / editor desk 真实 DOM / 占位 / placement 重启恢复）、`apps/dev/test/coupling.spec.ts`（包依赖与服务 inject 图无环、note 不反向依赖 editor）；全量 67 文件 / 322 用例，`pnpm typecheck`、`pnpm build`、Vite build 通过。真实 Chromium（Playwright）1440×900 / 760×820：fresh 与 demo 都只有一个 stage 根，可选插件 0 个启用，editor desk 在 stage 内，demo 37 条边，设置面板打开，axe WCAG AA 0 violations。
- 无障碍：修掉编辑器 tablist 的 `aria-required-children`（关闭按钮是鼠标快捷入口，移出读屏树与 Tab 顺序；关闭操作由编辑器头部按钮提供）。
- 边界：状态栏 surface、面板节点化、列表独立视图仍未做；stage 仍假设一个舞台、workbench 仍假设一个 canvas 节点。表面拖动 / 缩放 / 停靠和 760 宽 demo editor 出屏在下一节补齐。


## 表面交互 / 工具栏成员 / 停靠栏（2026-12-19）

- **表面几何**：`stage` 统一接管表面拖动、缩放、边缘停靠，并为停靠表面提供 `↗` 收回按钮：`dragHandle` 决定可拖区域，8 个 resize handle（box）或内侧 handle（dock），拖到舞台左 / 右 / 下边显示 dock preview；pointer 坐标以 stage root 为基准，拖拽中按 grab 偏移跟随，视口内 clamp。拖拽开始会把表面提到最前（order + 1）；从浮动停靠时保存 `restore`，拖离停靠边时恢复原来的浮动大小。
- **editor 几何**：editor 协议用 `placement(node)` 把 desk 数据的 dock / rect 交给舞台；`DeskSurface` 进入 hosted 模式后只负责内容，自身拖动 / 缩放 / 停靠入口禁用；舞台 `place` 回调把最终 placement 镜像回 desk 数据。760 宽 demo desk 现在被 clamp 到视口内（x 由 840 → 184），不再出屏。
- **工具栏成员**：`toolbar-main.commands` 现在是用户可编辑的成员列表，按钮可在栏内拖动换位（插入指示 + 顺序持久化）；命令贡献只负责 materialize command 节点，`known` 记录已接纳的 command，用户拖出后不会被 `sync` 自动加回。拖按钮到画布是移动；任意支持 `shortcut` role 的节点（note / label / entry / block / relation 等）可拖入工具栏；工具栏表面提供 drop handle，stage 的 `skein:node-drop` 路由负责跨表面落点。顶栏加了可拖 grip；box 模式使用 `fitWidth` + `ResizeObserver`，宽度随内容变化并写回 placement；`toolbar → workbench` 用 `workbench.dropAt`，拖到停靠栏会被收纳而不是落在栏背后。
- **停靠栏**：改为 workbench 画布世界容器（不是固定 chrome 工具栏）。`CanvasData.dock` 持久化 `panel / window` 模式与 x/y/w/h，默认 `panel` 随画布相机移动；可拖 bar 背景移动、拖右下角缩放、pin 切换窗口固定（切换时保持屏幕位置/大小）。停靠节点仍是 `canvas.items` 的图节点，workbench 用 chip 的 DOM box 反算世界坐标并继续绘制连接；chip 可点击、拖回画布或拖到工具栏。移除额外标题/计数，只保留旧版界面 的「把卡片拖到这里」；organize 只保留面板 / 命令，不再注册 stow surface。
- **拖拽清理**：所有指针拖拽统一在越过阈值后 pointer capture，监听 `buttons=0` / `lostpointercapture` / 窗口失焦 / pointercancel，并按 pointerId 过滤；toolbar / workbench / dock 在拖拽期间延后刷新，pointercancel 回滚。修复松手后继续拖动、ghost / 插入指示器残留、click 丢失和拖拽被重绘打断。
- **验证**：67 文件 / 327 tests；typecheck、tsc -b、Vite build 通过；真实 Chromium 1440×900 / 760×820 验证：editor 拖 / 缩放 / 左停靠 / 停靠边缩放 / 拖出恢复、工具栏 command 拖出不复制、note 拖入拖出工具栏、工具栏 surface 拖动且 box 宽度随内容变化、工具栏按钮换位、拖拽松手 / 失焦 / pointercancel 清理、停靠栏移动 / 缩放 / 随画布平移缩放 / pin 窗口固定、停靠后 37 条边与节点连接保留、卡片拖入/拖出停靠栏；axe WCAG AA 0 violations。
- **边界**：工具栏 surface 目前只移动、未 dock；面板 / 状态栏仍未 surface 化；多舞台 / 多 canvas 仍未做。

## 状态栏 / 工具栏表面（2026-12-23）

- **状态栏 surface**：`plugin-status` 不再通过 screen host 挂载底部 bar。协议新增 `surface` role，`statusbar-main` 默认 `{ kind: 'dock', edge: 'bottom', size: 30 }` / order 30，声明 move / resize / 四边 dock；`StatusService` 只负责 bar 内部 DOM 与贡献，stage 持有 wrapper。`status.visible` 通过 `stage.setSurfaceHidden` 隐藏 / 恢复表面，不卸载 DOM、不删除节点；插件热插拔时节点保留。
- **工具栏 surface**：capabilities 增加 `resize: true` 与 `dock: ['top','right','bottom','left']`，`minW: 240 / minH: 42`；停靠到左 / 右时 `.topbar` 转纵向布局，顶 / 底停靠给舞台 `↗` 收回按钮留出右侧空间。
- **fitWidth 与几何**：`StageItem` 增加持久化的 `fitWidth` 覆盖；工具栏 box 横向缩放后写 `fitWidth: false`，宽度不再被 ResizeObserver / 内容宽度顶回。从 anchor 直接停靠时保存拖动前视觉盒的 `restore`，收回 / 拖离停靠边不会变成满屏高度。stage 最小尺寸下限 40 → 24，使 30 高状态栏的数据与显示一致。
- **验证**：69 文件 / 348 tests；`tsc -p tsconfig.check.json --noEmit`、`tsc -b` 通过。真实 Chromium（Playwright）1440×900 / 760×820：状态栏挂在 stage 且默认底部 dock、隐藏 / 显示保留节点与 DOM、工具栏拖到左边缘停靠 / 停靠边缩放 / 收回 / box 横向缩放并持久化 `fitWidth: false`、状态栏拖成 box 再拖回底边停靠；axe WCAG AA 0 violations；无 console error。
- **边界**：面板节点化（设置 / TODO / 日程 / 仓库 / AI / PDF / 宏 / 导出等）、工作台列表独立视图、多舞台 / 多 canvas 仍未做。

## 面板节点化第一批：设置 / 待办 / 日程（2026-12-23）

- **节点与协议**：`settings-panel` / `todos-panel` / `schedule-panel`（owner 为各自插件，data `{ kind, open }`）注册 `surface` role；默认 `box` 落位（order 60 / 62 / 64），header 作为 `dragHandle`，声明 move / resize / 四边 dock。节点首次 `open` 时才创建。
- **开关与生命周期**：关闭按钮 / Esc 写 `open:false` 并调用 `stage.setSurfaceHidden(id, true)`，节点与 DOM 保留；重新打开写 `open:true` 并复用同一 wrapper / DOM。布局与 open 状态持久化在 nodes.json，重启恢复（关闭状态保持隐藏）。
- **可选插件热插拔**：待办 / 日程停用后不删除节点和 open 状态，舞台显示“没有可用的协议”占位；重新启用后重新挂载并恢复面板。`bundle` / `?legacy` 没有 stage 服务，保持 screen overlay 行为。
- **验证**：69 文件 / 352 tests；`tsc -p tsconfig.check.json --noEmit`、`tsc -b`、Vite build 通过。真实 Chromium 1440×900 / 760×820：设置面板在 stage 内（0 overlay）、关闭 / 重开同 DOM、拖动 / 左停靠 / 收回；待办 / 日程面板可开关；待办插件停用显示占位、重装恢复；axe WCAG AA 0 violations；无 console error。
- **仓库面板**：`apps/dev` 的 `registerVaultUi` 在 下同样改为 surface 节点 `vaults-panel`（owner `vaults`，`{ kind, open }`），默认 box / order 66；关闭隐藏保留节点 / DOM，重开复用；`?legacy` 仍走浮层。353 tests；Chromium 1440 / 760 验证打开 / 关闭 / 重开同 DOM / 拖动 / 左停靠 / 收回与 axe 0 violations。
- **AI / MCP 面板**：`ai-panel` / `ai-mcp-panel`（同一 owner `ai` 下按 node kind 路由到 `ai-panel` / `ai-mcp` protocol）。AI 默认 box 避开顶栏（x960/y64/480×760），MCP 默认 box 620×600；关闭保留节点 / DOM、重开同 DOM、插件停用占位 / 重装恢复。stage 增加 `isMounted`，未挂载舞台时面板回退 screen 浮层。354 tests；Chromium 1440 / 760 验证 AI / MCP 面板、热插拔与 axe 0 violations。
- **边界**：PDF / 宏 / 导出等面板仍为模态浮层；工作台列表独立视图、多舞台 / 多 canvas 仍未做。

### 导出预览节点化（2026-12-23）

- `export-panel` 成为 surface 节点（owner `export-pdf` / protocol `export-panel` / order 72，默认 box x260/y64/920×760），数据 `{ kind, open, noteId }`；关闭隐藏保留节点 / DOM，重开复用外层面板 DOM，换笔记只更新内部预览与 `noteId`。
- 插件停用保留节点并显示未解释占位；重装后按 `noteId` 重新读取笔记、重建预览并启用打印。打印 iframe 在 surface 模式下挂到舞台容器。
- 验证：69 文件 / 355 tests；typecheck、tsc -b、Vite build 通过；Chromium 1440 / 760 导出面板在 stage（0 overlay）、关闭 / 重开同 DOM、停用占位 / 重装恢复，axe 0 violations。
- **边界**：PDF / 宏面板仍为模态浮层；工作台列表独立视图、多舞台 / 多 canvas 仍未做。

### PDF 文献库 / 阅读器节点化（2026-12-23）

- `pdf-library-panel`（order 74，box 760×680）与 `pdf-viewer-panel`（order 76，box 1040×760，`{ kind, open, pdfId }`）成为 surface 节点；owner `pdf` 的协议路由按 kind 分流到 `pdf-library-panel` / `pdf-viewer-panel`。库关闭保留节点 / DOM、重开同 DOM；打开文献时库隐藏、阅读器显示；阅读器停用 / 刷新按 `pdfId` 重新读取并重建 iframe。
- PDF 卡片 a11y role 由 button 改为 article，修复 workbench 卡片内连接端口按钮导致的 nested-interactive 与 label-content-name-mismatch。
- 验证：69 文件 / 356 tests；typecheck、tsc -b、Vite build 通过；Chromium 1440 / 760 验证库 / 阅读器在 stage（0 overlay）、关闭 / 重开同 DOM、阅读器热插拔恢复与 axe 0 violations。
- **边界**：宏面板仍为模态浮层；工作台列表独立视图、多舞台 / 多 canvas 仍未做。

### 宏面板 / 宏编辑器节点化（2026-12-23）

- `macro-panel`（order 78，box 620×640）与 `macro-editor-panel`（order 80，box 720×700，`{ kind, open, macroId }`）成为 surface 节点；owner `macro` 按 kind 与宏 / 命令节点分流。关闭保留节点 / DOM，主面板重开同 DOM；编辑器被 MacroPanel 复用，切换宏时更新 `macroId` 并重建步骤面板；插件停用保留两个节点并显示占位，重装时协议 mount 的 `attachEditorPanel` 重新创建编辑器。
- 宏卡片 a11y role 由 button 改为 article，修复 workbench 连接端口导致的 nested-interactive 与 label-content-name-mismatch。
- 验证：69 文件 / 357 tests；typecheck、tsc -b、Vite build 通过；Chromium 1440 / 760 验证宏面板 / 编辑器在 stage（0 overlay）、关闭 / 重开、编辑 / 热插拔恢复与 axe 0 violations。
- **边界**：面板节点化完成；工作台列表独立视图、多舞台 / 多 canvas 仍未做。

### 列表视图节点与收纳归 organize（2026-12-23）

- workbench 同时拥有 `canvas` / `list` 两个 view node；`list` 数据固定存 `{ kind:'list', source: canvasId, active }`，旧 `view:'list'` 在启动迁移；`view()/setView()` 只更新 list 节点，canvas 不再保留 `view`。新增 `list` protocol（当前无 surface role）。
- 收纳状态落到 organize 的 `organize-stow` 节点（`{ kind:'stow', items }`）；workbench 新增 `WorkbenchStowProvider`（stowed / action / drop / release），画布、列表、停靠栏按 provider 过滤和给动作，移除 `CanvasItem.hidden` 与 `setStowed/unstowAll`。organize 停用后 provider 清空、全部节点显示、stow 节点保留；重装恢复。
- 列表行 a11y role 改 article，消除操作按钮嵌套交互。验证：69 文件 / 358 tests；typecheck、tsc -b、Vite build；Chromium 1440 / 760 验证 list 节点 / 视图切换 / stow 命令与动作 / organize 停用重装 / axe 0。
- **边界**：多画布 / 多舞台、`list` 独立 stage surface、壳清理仍未做。

### 多画布 / 多舞台节点实例（2026-12-23）

- workbench：多 canvas 节点各存 items / camera / dock / active，独立 list 节点；新增 `canvases` / `createCanvas` / `setCanvas`。同一时间只渲染 active canvas，进入舞台的 canvas surface 用 `applies: active` 过滤。
- stage：多 stage 节点各存 items / active；新增 `stages` / `createStage` / `setStage`，同一时间只挂载 active stage。`syncItems` 移除 applies 不再成立的 item，`render` 先卸载再挂载，修复换宿主时旧 destroy 收走新 DOM。
- 验证：69 文件 / 361 tests；typecheck、tsc -b、Vite build；Chromium 1440 / 760 验证第二画布 / 第二舞台创建、切换、DOM 重新挂载与 axe 0。
- **边界**：同时挂载多个舞台 / 画布（每个独立 DOM / 几何）、`list` 独立 stage surface、Phase 5 壳清理仍未做。

### Phase 5 壳清理第一批（2026-12-23）

- 帮助 / 命令面板 / 搜索浮层改走 `ctx.screen.overlay`，移除各自 backdrop、document Esc、遮罩点击与 body append；测试断言 `screen.overlays`。
- shell 不再有固定 `#topbar`：HTML 删除，legacy shell 自建，顶栏只来自 toolbar surface。
- 验证：69 文件 / 361 tests；typecheck、tsc -b、Vite build；Chromium 1440 / 760 验证浮层在 `.skein-screen`、无 `#topbar`、axe 0。
- **边界**：markdown-view 对话框、label / entry popover、toolbar 更多菜单仍直接 body 挂载；workbench.mount / toolbar.mount 入口保留；同时挂载多舞台 / 画布、list 独立 stage surface 仍未做。

### Phase 5 壳清理第二批（2026-12-23）

- markdown-view 阅读 / 编辑对话框改走 `screen.overlay`；编辑器取消 / 保存 / 替换用 suppress 标记避免 onClose 误触发 onCancel。
- label / entry 创建 popover 与 toolbar 更多菜单改挂 `screen.host()`，设置 pointer-events，不再直接 append body。
- 源码直接 append body 仅剩 ghost / 测量元素与 screen 服务兜底 host。
- 验证：69 文件 / 361 tests；typecheck、tsc -b、Vite build；Chromium 1440 / 760 验证 markdown 对话框、label / entry popover、toolbar 更多菜单在 `.skein-screen`，label popover axe 0。
- **边界**：`workbench.mount` / `toolbar.mount` 内部 / 测试入口保留；同时挂载多舞台 / 画布、list 独立 stage surface 仍未做。

### 目标收尾（2026-12-23）

- 本轮 迁移目标项已完成：状态栏 / 工具栏 surface、设置 / 待办 / 日程 / 仓库 / AI / MCP / 导出 / PDF / 宏 / 宏编辑器面板节点化、列表独立视图节点与 organize 收纳 provider、多画布 / 多舞台节点实例与 active 切换、Phase 5 壳与直接 body 浮层清理。
- 后续可选增强：同时挂载多个舞台 / 画布（每个独立 DOM / 几何）、`list` 独立为 stage surface、内部 / 测试用 `workbench.mount` / `toolbar.mount` 入口清理。
- 最终基线：69 文件 / 361 tests；typecheck、tsc -b、Vite build；真实 Chromium 1440×900 / 760×820，axe WCAG AA 0 violations，无 console error。

### 最终审计与清理（2026-12-24）

- **补齐行为**：note 订阅外部文件变更（新增 / 修改 / 删除 / 重命名）、`note.defaultForm`、`index` 索引写入、`text.save` / `text.form` / `text.rebind`；搜索改为读取索引；入口补常用软件预设与管理面板。
- **清理旧代码**：删除旧版界面专属包（`plugin-ui`、`plugin-workspace`、旧 `plugin-commands` / `plugin-search` / `plugin-organize` / `plugin-status` / `plugin-entry` / `plugin-export-pdf` / `plugin-pdf` / `plugin-macro` 的旧实现、旧 `plugin-text` 插件与 UI 外壳）、旧 `bundle-default`、`apps/dev` 的旧入口 / shell / CSS 和旧测试；共享服务中的 screen overlay 回退路径删除，面板只走 stage surface。
- **合并共享实现**：`EditSession` / Live Preview 留在 `plugin-editor`；PDF / 宏的面板与服务留在各自包内，实现合并进 canonical 包名。
- **移除版本标签**：14 个带版本后缀的包名、`main` / 测试文件名、CSS 类与 keyframes、DOM id、插件 id、源代码标识符、文档与 README 中的版本标签全部清理；lockfile 通过 `pnpm install` 重新生成。
- **测试补强**：新增外部同步 / 索引 / 默认形态 / 新命令 / 入口面板测试，补 commands / screen 服务直测、stage / workbench 旧数据迁移测试、应用壳接线测试。
- **验证**：`tsc -p tsconfig.check.json --noEmit`、`tsc -b`、`vitest run`（46 文件 / 225 用例）、`vite build` 全部通过；旧版界面 / 旧 bundle 的 import 与构建入口不再存在。
