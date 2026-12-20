import type { Context } from 'cordis'
import type { NodeProtocol } from '@skein/plugin-protocols'
import { entryData, ENTRY_OWNER, ENTRY_PROTOCOL, EntryServiceImpl } from './service.js'
import { entryRoles } from './ui.js'
import { registerEntryCreate } from './create.js'

export type {
  EntryAction,
  EntryData,
  EntryDraft,
  EntryPatch,
  EntryProvider,
  EntryProviderInfo,
  EntryRole,
  EntryService,
  EntryTone,
  EntryView,
  ParsedTarget,
} from './service.js'
export {
  ENTRY_CARD_SIZE,
  ENTRY_OWNER,
  ENTRY_PROTOCOL,
  ENTRY_TONES,
  EntryError,
  EntryServiceImpl,
  URL_PROVIDER_KIND,
  entryData,
  hostOfAction,
  normalizeTarget,
} from './service.js'
export { entryRoles, injectEntryStyle } from './ui.js'

const entryProtocol = (roles: ReturnType<typeof entryRoles>): NodeProtocol => ({
  id: ENTRY_PROTOCOL,
  label: '入口',
  roles,
})

export const name = 'entry'
export const inject = ['nodes', 'protocols', 'external']

export function apply(ctx: Context): void {
  const service = new EntryServiceImpl(ctx)
  ctx.effect(() =>
    ctx.protocols.registerOwner({
      id: ENTRY_OWNER,
      resolve(node) {
        return node.owner === ENTRY_OWNER && entryData(node) ? ENTRY_PROTOCOL : null
      },
    }),
  )
  ctx.effect(() => ctx.protocols.registerProtocol(ENTRY_OWNER, entryProtocol(entryRoles(service))))
  registerEntryCreate(ctx, service)
}

export default { name, inject, apply }
