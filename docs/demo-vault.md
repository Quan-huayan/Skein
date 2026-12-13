# 微积分概念地图（演示 vault）

`vaults/calculus/` 是随仓库发布的演示 vault。它是一份普通的 md vault：没有数据库、没有账户，也不依赖本机配置。把目录拷到任何装有 Skein 的机器上，都能直接打开。

## 规模

| 内容 | 数量 |
| --- | --- |
| 笔记 | 28 篇 |
| 画布概念节点 | 28 个 |
| 连接短语节点 | 10 个 |
| 有向连接 | 37 条 |
| 画布尺寸 | 1440 × 900（全部节点不重叠） |

中心是「微积分」卡片，向外分成六条主线：

- **基础**：函数 → 极限 → 连续性、无穷小、ε-δ 定义、洛必达法则
- **微分**：导数 → 变化率、切线、链式法则、中值定理、微分、最优化
- **积分**：积分 → 黎曼和、定积分、不定积分、微积分基本定理
- **级数**：级数 → 泰勒展开、收敛性
- **多元**：多元函数 → 偏导数、多重积分、向量场
- **应用**：微分方程 → 建模

「微积分 → 基础 → 极限」这类关系不是直接画一条线，而是一个可拖动的**连接短语节点**：`概念 → 连接短语 → 概念`。连接短语也能继续分叉到其它概念，所以同一组概念可以表达多种关系。

## 打开方式

### 浏览器（推荐录 demo）

```bash
pnpm dev
```

打开 <http://127.0.0.1:5173/?vault=calculus&no-intro>。

`?vault=calculus` 会把 `vaults/calculus/` 的 Markdown、`workspace.json` 与 `.skein/ids.json` 装进浏览器 localStorage；`no-intro` 跳过开场动画。这个模式只用于开发和演示，数据仍在浏览器里。

### Tauri（真实桌面应用）

```bash
SKEIN_VAULT="$PWD/vaults/calculus" bash scripts/run-tauri-wslg.sh
```

Windows 原生构建同理，先设置 `SKEIN_VAULT` 再启动或打包。Tauri 直接读写 vault 目录，不会复制一份到 app-data。

> [!tip] 小窗口
> 概念地图按 1440 × 900 设计。窗口较窄时用滚轮缩小，或拖动画布平移；布局本身不会随窗口重排。

## 目录结构

```text
vaults/calculus/
├── .skein/ids.json       # 路径 ↔ UUID，卡片 ref 靠它解析
├── notes/*.md            # 28 篇纯 Markdown 笔记
└── workspace.json        # 画布、卡片位置、连接短语、边
```

`notes/` 里每篇笔记都以一级标题开头，正文包含定义、公式（KaTeX）、表格、callout 与 `[[wikilink]]`。笔记之间的链接与画布上的边是两套独立数据：删掉 `workspace.json` 只会丢布局，笔记仍在；反过来，删掉笔记文件后画布会留下占位卡片。

## 重新生成布局

笔记正文是手写的；卡片坐标、UUID 与边由脚本生成：

```bash
node scripts/build-demo-vault.mjs
```

脚本会做这些检查：

- `notes/` 的文件集合必须与布局清单一致；
- 每篇笔记必须有且只有一个一级标题；
- 卡片与连接短语不得重叠，且必须落在 1440 × 900 内；
- 所有 `[[wikilink]]` 必须能解析到某篇笔记；
- 连接端点必须存在，同一对节点不能重复连接。

生成是确定性的：同一份笔记重复运行会得到相同的 UUID 与 `workspace.json`。

## 测试

```bash
pnpm vitest run packages/host/test/demo-vault.spec.ts
```

测试会把整个 vault 读进内存文件系统，真正启动默认 bundle，然后断言：

- 28 个 note 节点都能解析到文件，画布上没有 missing 卡片；
- 10 个连接短语与 37 条边都在 doc 里；
- 所有 wikilink 都能解析；
- 所有画布节点不重叠且位于设计视口内。

## 录 demo 的建议顺序

1. 打开 `?vault=calculus&no-intro`，先展示整张概念地图。
2. 拖动「核心工具」连接短语，说明关系节点也能移动。
3. 双击「微积分」卡片，在 desk 里打开正文，展示 KaTeX、Mermaid、callout 与 wikilink。
4. 点「导数」卡片右下角「连接」，再点「积分」，输入「互逆」，演示新建连接短语。
5. 打开搜索（`Ctrl/Cmd+K`），搜索「极限」，展示正文命中与快速切换。
6. 最后回到画布，缩放/平移一下，说明布局与内容都来自 vault 文件。
