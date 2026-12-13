/** 构建期常量：dev 构建或 `?debug` 时显示调试 HUD。 */
export function isDebugBuild(dev: boolean, search: string): boolean {
  if (dev) return true
  try {
    return new URLSearchParams(search).has('debug')
  } catch {
    return false
  }
}
