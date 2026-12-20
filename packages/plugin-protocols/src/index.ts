import type { Context } from 'cordis'
import { ProtocolsServiceImpl } from './service.js'
import { NodesServiceImpl } from './nodes.js'

export type {
  NodeProtocol,
  NodeProtocolRole,
  ProtocolId,
  ProtocolConnection,
  ProtocolInterpretation,
  ProtocolOwner,
  ProtocolRenderContext,
  Protocols,
  SurfaceCapabilities,
  SurfaceDockEdge,
  SurfaceDropInput,
  SurfaceFamily,
  SurfaceHandle,
  SurfacePlacement,
} from './service.js'
export { ProtocolError, ProtocolsServiceImpl } from './service.js'
export { NodeStoreError, NodesServiceImpl } from './nodes.js'
export type { Nodes, SpawnOptions } from './nodes.js'

export const name = 'protocols'
export const inject = ['storage']

export async function apply(ctx: Context): Promise<void> {
  const nodes = new NodesServiceImpl(ctx, ctx.storage)
  await nodes.init()
  new ProtocolsServiceImpl(ctx)
  ctx.effect(() => () => {
    void nodes.flush().finally(() => nodes.dispose())
  })
}

export default { name, inject, apply }
