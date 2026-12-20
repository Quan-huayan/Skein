# 多仓库（2026-12-14）

Skein 之前只有一个 `SKEIN_VAULT` / 一份浏览器 localStorage。现在顶栏「仓库」可以列出、新建、切换多个仓库；原生宿主还可以打开任意已有文件夹。

## 为什么要重新 boot Cordis

仓库不是 ui / workspace / text 插件里的一个字段，而是**一整棵插件图的数据边界**。同一棵 Cordis root 下同时挂两套 ui / workspace / text 会让 service 名字冲突；给所有 key 拼 `vaultId:` 前缀又把隔离偷偷塞回数据层。因此实现选择：

1. 切换前先 `app.dispose()`：flush workspace、editor buffer、草稿与 meta 写入，再拆掉当前 Cordis root。
2. 宿主切到目标仓库（浏览器切 localStorage 前缀；Tauri 切目录并打开该仓库的 meta SQLite）。
3. 整页重新 boot：新仓库拿到一份新的 `HostPrimitives`（fs / store），插件按 bundle 重新装配，得到全新的 Cordis root。

这样每个仓库的 ViewState、索引、草稿、插件 settings 天然隔离，不存在“关闭仓库后旧事件还在”或“store 分片串仓”的问题。代价是切换会重载页面，代价换取的是不用在 Cordis 里维护 N 套同名的 service。

## 数据在哪

- 仓库列表和 active 仓库：浏览器 / Tauri WebView 的 localStorage（`skein:vaults:index`）。
- 浏览器仓库内容：`skein:vault:`（默认仓库，兼容旧数据）；其它仓库 `skein:vault/<id>/`。meta 同理，默认仓库沿用 `skein:meta:`，其它仓库 `skein:meta/<id>/`。
- Tauri 仓库内容：真实目录；默认仓库沿用现有 `skein.db`，其它仓库在 app-data 下按仓库路径哈希得到独立的 `vault-<hash>.db`。切仓库时 Rust 同时替换 fs watcher、meta 连接和活动目录。

## Host 契约

`@skein/host` 增加可选原语：

```ts
interface VaultHost {
  current(): Promise<string> // 宿主默认 / 当前仓库的绝对路径
  create(name: string): Promise<string> // 在当前仓库父目录建空仓库
  open(path: string): Promise<string> // 只切到已存在目录，返回规范化路径
}
```

浏览器 dev host 没有真实目录，由 `apps/dev/src/vaults.ts` 的 `VaultManager` 在 localStorage 里模拟列表与 per-vault 前缀。`VaultHost` 不进入 bundle，也不被业务插件 inject：它属于 Host 层，组装层（apps/dev）负责编排序。

## 边界

- 一次只激活一个仓库；没有同时打开两棵树。
- 原生宿主的仓库切换会重启 WebView 页面，未保存内容在 `app.dispose()` 里先 flush；如果目标目录失效，回退到旧仓库并显示上一次切换的错误。
- 新建仓库默认落在当前仓库父目录；任意已有文件夹用“打开文件夹”登记。
- 每个仓库有自己的 settings（主题 / 语言等），因为 settings 也走该仓库的 meta。
