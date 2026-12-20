/**
 * Dev harness 入口。
 *
 * 默认走 v2（node / protocol + Flowing UI）；旧 UI 保留在 `?legacy` 作为回退。
 * 两种模式各自加载 CSS，互不污染。
 */
const params = new URLSearchParams(location.search)
if (params.has('legacy')) {
  await import('./legacy-main.js')
} else {
  await import('./v2-main.js')
}

export {}
