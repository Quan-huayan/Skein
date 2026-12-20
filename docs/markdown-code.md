# Markdown 代码块

围栏代码块现在和普通段落一样走 `domain/markdown.ts` 唯一管线，但多了一层可见的代码容器。

## 输出

````markdown
```ts
const answer = 42
```
````

渲染成：

```html
<div class="skein-md-code" data-code="..." data-lang="ts">
  <div class="skein-md-code-head">
    <span class="skein-md-code-lang">ts</span>
    <button type="button" class="skein-md-copy" data-copy>复制</button>
  </div>
  <pre><code class="language-ts">...</code></pre>
</div>
```

- `data-code` 保留原始源码，用于复制和 hydrate；`data-lang` 是语言标签。
- `mermaid` 仍走原来的 Mermaid 分支，不会被包成普通代码块。
- 没有语言信息的围栏显示 `text`，仍可复制。

## 高亮

- `hydrateMarkdown()` 调用 `hydrateCodeBlocks()`，按需 `import('highlight.js/lib/common')`；只对 `hljs.getLanguage(lang)` 认得的语言着色，未知语言保持 escape 后的等宽源码。
- 高亮用语义 class（`hljs-keyword` / `hljs-string` / …），CSS 在 `plugin-editor` 里映射到 `--skein-*` token，深浅主题共用。
- 复制按钮在 hydrate 时挂载；Clipboard API 不可用时退回临时 textarea + `execCommand('copy')`。
- Live Preview 的 `MarkdownBlockWidget`、Markdown 嵌入、导出 PDF 的预览都调用同一套 `renderMarkdown` / `hydrateMarkdown`。

## 边界

- 没有行号、折叠、自动换行开关和语言选择器。
- highlight.js 的 common 语言集涵盖常用语言；极冷门语言需要按需 import 对应 grammar。
- 打印时复制按钮隐藏；长行在打印样式中会换行（`pre-wrap`），屏幕预览保持横向滚动。
