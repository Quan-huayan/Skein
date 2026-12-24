import type { Context } from 'cordis'
import type { NodeProtocol } from '@skein/plugin-protocols'
import { entryData, ENTRY_OWNER, ENTRY_PROTOCOL, EntryServiceImpl } from './service.js'
import {
  ENTRY_PANEL_PROTOCOL,
  EntryPanel,
  entryPanelSurfaceRole,
  readPanelOpen,
  type PanelRuntime,
} from './panel.js'
import { entryRoles, injectEntryStyle } from './ui.js'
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
export { ENTRY_PRESETS, presetDraft } from './presets.js'
export {
  ENTRY_PANEL_ID,
  ENTRY_PANEL_KIND,
  ENTRY_PANEL_PROTOCOL,
  EntryPanel,
  readPanelOpen,
} from './panel.js'
export { entryPresetGrid, entryRoles, injectEntryStyle } from './ui.js'

const entryProtocol = (roles: ReturnType<typeof entryRoles>): NodeProtocol => ({
  id: ENTRY_PROTOCOL,
  label: '入口',
  roles,
})

export const name = 'entry'
export const inject = ['nodes', 'protocols', 'external']

export function apply(ctx: Context): void {
  injectEntryStyle()
  const service = new EntryServiceImpl(ctx)
  const panel = new EntryPanel(service)
  ctx.effect(() =>
    ctx.protocols.registerOwner({
      id: ENTRY_OWNER,
      resolve(node) {
        if (node.owner !== ENTRY_OWNER) return null
        if (readPanelOpen(node) !== null) return ENTRY_PANEL_PROTOCOL
        return entryData(node) ? ENTRY_PROTOCOL : null
      },
    }),
  )
  ctx.effect(() => ctx.protocols.registerProtocol(ENTRY_OWNER, entryProtocol(entryRoles(service))))

  // 管理面板优先实现为 stage surface 节点；stage 是可选伴侣，缺席时面板走浮层。
  ctx.inject(['nodes', 'protocols', 'stage'], (sub) => {
    const { nodes, stage } = sub as unknown as PanelRuntime
    panel.setSurfaceRuntime({ nodes, stage })
    sub.effect(() =>
      sub.protocols.registerProtocol(ENTRY_OWNER, {
        id: ENTRY_PANEL_PROTOCOL,
        label: '入口管理',
        roles: { surface: entryPanelSurfaceRole(panel) },
      }),
    )
    sub.effect(() => () => panel.setSurfaceRuntime(undefined))
  })

  // workbench 是可选伴侣：负责「放到画布」。
  ctx.inject(['workbench'], (sub) => {
    const workbench = sub as unknown as { workbench: { place(nodeId: string): unknown } }
    panel.setPlacer((id) => workbench.workbench.place(id))
    sub.effect(() => () => panel.setPlacer(null))
  })

  // 工作区里入口节点新增 / 修改 / 删除时，面板若开着就刷新列表。
  ctx.effect(() =>
    ctx.on('nodes/changed', (event) => {
      if (event.owner !== ENTRY_OWNER) return
      panel.refresh()
    }),
  )
  ctx.effect(() => () => panel.teardown())

  registerEntryCreate(ctx, service, panel)
}

export default { name, inject, apply }
