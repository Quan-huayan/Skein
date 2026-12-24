import type { Context } from 'cordis'
import { ScreenService } from './service.js'

export { ScreenService } from './service.js'

export const name = 'screen'
export const inject = []

export function apply(ctx: Context): void {
  const service = new ScreenService(ctx)
  ctx.effect(() => () => service.dispose())
}

export default { name, inject, apply }

