import type { Context } from 'cordis'
import type { NodeData, NodeId, NodeRecord, ScreenOverlay } from '@skein/protocol'
import type { VaultController, VaultEntry } from './vaults.js'

const PANEL_OWNER = 'vaults'
const PANEL_PROTOCOL = 'vaults'
const PANEL_KIND = 'vaults-panel'
const PANEL_ID = 'vaults-panel'

interface PanelNodes {
  get(id: NodeId): NodeRecord | null
  list(owner: string): NodeRecord[]
  spawn(owner: string, data: NodeData, options?: { id?: NodeId }): NodeRecord
  update(id: NodeId, owner: string, data: NodeData): NodeRecord
}

interface PanelStage {
  readonly isMounted: boolean
  setSurfaceHidden(nodeId: NodeId, hidden: boolean): void
  refresh(): void
}

interface PanelProtocols {
  registerOwner(owner: { id: string; resolve(node: NodeRecord): string | null }): () => void
  registerProtocol(owner: string, protocol: unknown): () => void
}

interface PanelRuntime {
  nodes: PanelNodes
  stage: PanelStage
}

const readPanelOpen = (record: NodeRecord | null | undefined): boolean | null => {
  if (!record || record.owner !== PANEL_OWNER) return null
  if (record.data === null || typeof record.data !== 'object' || Array.isArray(record.data)) return null
  const data = record.data as { kind?: unknown; open?: unknown }
  if (data.kind !== PANEL_KIND) return null
  return data.open === true
}

const STYLE_ID = 'skein-vaults-style'
const CSS = `
.skein-vaults-overlay { align-items: center; }
.skein-vaults { display: flex; flex-direction: column; width: min(520px, 100%); max-height: min(620px, 84vh);
  overflow: hidden; color: var(--skein-text); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); border-radius: 16px;
  box-shadow: 0 28px 90px rgba(0, 0, 0, .32), 0 2px 8px rgba(0, 0, 0, .12);
  font: var(--skein-ui-size)/1.5 var(--skein-font-ui); }
.skein-stage-item .skein-vaults { width: 100%; height: 100%; max-width: none; max-height: none; }
.skein-vaults:focus { outline: none; }
.skein-vaults-head { display: flex; align-items: center; justify-content: space-between; gap: 16px;
  flex: none; padding: 16px 18px 12px; }
.skein-vaults-head h2 { margin: 0; font-size: 16px; font-weight: 650; letter-spacing: -.01em; }
.skein-vaults-close { color: var(--skein-text-muted); background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: 8px; padding: 4px 10px;
  font: 11.5px/1.35 var(--skein-font-ui); cursor: pointer; }
.skein-vaults-close:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-vaults-list { display: flex; flex-direction: column; gap: 4px; min-height: 0; overflow: auto;
  padding: 0 10px 10px; }
.skein-vaults-item { display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 12px;
  text-align: left; color: var(--skein-text); background: transparent; border: 1px solid transparent;
  border-radius: 10px; font: inherit; cursor: pointer; }
.skein-vaults-item:hover { background: var(--skein-bg-hover); }
.skein-vaults-item.is-current { background: var(--skein-bg-elevated); border-color: var(--skein-border); }
.skein-vaults-mark { display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 26px; height: 26px; color: var(--skein-text-faint); background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: 8px; font-size: 12px; }
.skein-vaults-item.is-current .skein-vaults-mark { color: var(--skein-accent);
  background: var(--skein-accent-soft); border-color: var(--skein-accent-line); }
.skein-vaults-copy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.skein-vaults-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 13px; font-weight: 600; }
.skein-vaults-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--skein-text-faint); font: 10.5px/1.4 var(--skein-font-mono); }
.skein-vaults-current { flex: none; margin-left: auto; color: var(--skein-accent);
  font-size: 10.5px; white-space: nowrap; }
.skein-vaults-forms { flex: none; display: flex; flex-direction: column; gap: 8px;
  padding: 12px 18px 14px; border-top: 1px solid var(--skein-border); }
.skein-vaults-form { display: flex; gap: 8px; }
.skein-vaults-input { flex: 1; min-width: 0; height: 32px; box-sizing: border-box; color: var(--skein-text);
  background: var(--skein-bg-input); border: 1px solid var(--skein-border-strong);
  border-radius: 8px; padding: 0 10px; font: 12px/1.4 var(--skein-font-ui); }
.skein-vaults-input:focus { outline: none; border-color: var(--skein-accent);
  box-shadow: 0 0 0 3px var(--skein-accent-soft); }
.skein-vaults-button { flex: none; height: 32px; padding: 0 13px; color: #fff;
  background: var(--skein-accent-fill); border: 1px solid var(--skein-accent-fill);
  border-radius: 8px; font: 12px/1.2 var(--skein-font-ui); cursor: pointer; }
.skein-vaults-button:hover:not(:disabled) { background: var(--skein-accent-fill-hover);
  border-color: var(--skein-accent-fill-hover); }
.skein-vaults-button.is-quiet { color: var(--skein-text); background: var(--skein-bg-alt);
  border-color: var(--skein-border); }
.skein-vaults-button.is-quiet:hover:not(:disabled) { background: var(--skein-bg-hover);
  border-color: var(--skein-border-strong); }
.skein-vaults-button:disabled { opacity: .45; cursor: default; }
.skein-vaults-error { margin: 0; color: var(--skein-danger); font-size: 11.5px; }
.skein-vaults-foot { flex: none; padding: 0 18px 14px; color: var(--skein-text-faint);
  font-size: 11px; line-height: 1.5; }
@media (max-width: 640px) {
  .skein-vaults { width: 100%; max-height: 80vh; border-radius: 14px; }
}
`;

let styleInjected = false

function injectStyle(): void {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.append(style)
}

function item(entry: VaultEntry, current: boolean): HTMLElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = `skein-vaults-item${current ? ' is-current' : ''}`
  button.dataset.vaultId = entry.id
  button.setAttribute('aria-current', current ? 'true' : 'false')
  const mark = document.createElement('span')
  mark.className = 'skein-vaults-mark'
  mark.textContent = current ? '✓' : '▤'
  mark.setAttribute('aria-hidden', 'true')
  const copy = document.createElement('span')
  copy.className = 'skein-vaults-copy'
  const name = document.createElement('span')
  name.className = 'skein-vaults-name'
  name.textContent = entry.name
  copy.append(name)
  if (entry.path) {
    const path = document.createElement('span')
    path.className = 'skein-vaults-path'
    path.textContent = entry.path
    path.title = entry.path
    copy.append(path)
  }
  button.append(mark, copy)
  if (current) {
    const badge = document.createElement('span')
    badge.className = 'skein-vaults-current'
    badge.textContent = '当前'
    button.append(badge)
  }
  return button
}

/**
 * 仓库切换面板。它只发“切换到哪个仓库”的意图；真正的 flush → 切换 Host →
 * 重建 Cordis root 由 app 组装层负责，UI 不直接碰存储。
 */
export function registerVaultUi(
  ctx: Context,
  vaults: VaultController,
  onSwitch: (id: string) => Promise<void>,
): () => void {
  injectStyle()
  let overlay: ScreenOverlay | null = null
  let panelEl: HTMLElement | null = null
  let stage: PanelStage | null = null
  let nodes: PanelNodes | null = null
  let panelNodeId: NodeId | null = null
  let openState = false
  let busy = false

  const findPanelNode = (): NodeRecord | null => {
    if (!nodes) return null
    for (const record of nodes.list(PANEL_OWNER)) {
      if (readPanelOpen(record) !== null) return record
    }
    return null
  }

  const ensurePanelNode = (open: boolean): NodeRecord | null => {
    if (!nodes) return null
    let record = panelNodeId ? nodes.get(panelNodeId) : null
    if (!record || readPanelOpen(record) === null) record = findPanelNode()
    if (!record) {
      const id = nodes.get(PANEL_ID) ? undefined : PANEL_ID
      record = nodes.spawn(PANEL_OWNER, { kind: PANEL_KIND, open } as NodeData, id ? { id } : undefined)
    } else if (readPanelOpen(record) !== open) {
      record = nodes.update(record.id, PANEL_OWNER, { kind: PANEL_KIND, open } as NodeData)
    }
    panelNodeId = record.id
    return record
  }

  const close = (): void => {
    const active = overlay
    if (active) {
      overlay = null
      active.close()
      panelEl = null
      openState = false
      return
    }
    if (!stage) return
    const id = panelNodeId
    openState = false
    if (!id) return
    stage.setSurfaceHidden(id, true)
    const record = nodes?.get(id)
    if (nodes && record && readPanelOpen(record) !== false) {
      nodes.update(id, PANEL_OWNER, { kind: PANEL_KIND, open: false } as NodeData)
    }
  }

  const createPanel = (modal: boolean): HTMLElement => {
    injectStyle()
    const panel = document.createElement('section')
    panel.className = 'skein-vaults'
    panel.setAttribute('role', 'dialog')
    if (modal) panel.setAttribute('aria-modal', 'true')
    panel.setAttribute('aria-label', '切换仓库')
    panel.tabIndex = -1

    const error = document.createElement('p')
    error.className = 'skein-vaults-error'
    error.setAttribute('role', 'alert')
    error.hidden = true
    const fail = (reason: unknown): void => {
      error.textContent = reason instanceof Error ? reason.message : '操作失败'
      error.hidden = false
    }

    const head = document.createElement('header')
    head.className = 'skein-vaults-head'
    const title = document.createElement('h2')
    title.textContent = '仓库'
    const closeButton = document.createElement('button')
    closeButton.type = 'button'
    closeButton.className = 'skein-vaults-close'
    closeButton.textContent = '关闭'
    closeButton.addEventListener('click', close)
    head.append(title, closeButton)

    const list = document.createElement('div')
    list.className = 'skein-vaults-list'
    const current = vaults.current()
    for (const entry of vaults.list()) {
      const row = item(entry, entry.id === current.id)
      row.addEventListener('click', () => {
        if (entry.id === current.id) {
          close()
          return
        }
        void switchTo(entry.id).catch(fail)
      })
      list.append(row)
    }

    const forms = document.createElement('div')
    forms.className = 'skein-vaults-forms'
    const createForm = document.createElement('form')
    createForm.className = 'skein-vaults-form'
    const nameInput = document.createElement('input')
    nameInput.className = 'skein-vaults-input'
    nameInput.type = 'text'
    nameInput.placeholder = '新仓库名称'
    nameInput.spellcheck = false
    nameInput.setAttribute('aria-label', '新仓库名称')
    const createButton = document.createElement('button')
    createButton.type = 'submit'
    createButton.className = 'skein-vaults-button'
    createButton.textContent = '新建仓库'
    createForm.append(nameInput, createButton)
    createForm.addEventListener('submit', (event) => {
      event.preventDefault()
      const name = nameInput.value.trim()
      if (!name) {
        fail(new Error('仓库名称不能为空'))
        nameInput.focus()
        return
      }
      void (async () => {
        if (busy) return
        busy = true
        createButton.disabled = true
        try {
          const entry = await vaults.create(name)
          // switchTo 自己会占住 busy；创建阶段和切换阶段不要互相挡住。
          busy = false
          await switchTo(entry.id)
        } catch (reason) {
          fail(reason)
          createButton.disabled = false
          busy = false
        }
      })()
    })
    forms.append(createForm)

    if (vaults.canOpenFolder) {
      const folderForm = document.createElement('form')
      folderForm.className = 'skein-vaults-form'
      const folderInput = document.createElement('input')
      folderInput.className = 'skein-vaults-input'
      folderInput.type = 'text'
      folderInput.placeholder = '已有文件夹的绝对路径'
      folderInput.spellcheck = false
      folderInput.setAttribute('aria-label', '已有文件夹的绝对路径')
      const openButton = document.createElement('button')
      openButton.type = 'submit'
      openButton.className = 'skein-vaults-button is-quiet'
      openButton.textContent = '打开文件夹'
      folderForm.append(folderInput, openButton)
      folderForm.addEventListener('submit', (event) => {
        event.preventDefault()
        const path = folderInput.value.trim()
        if (!path) {
          fail(new Error('文件夹路径不能为空'))
          folderInput.focus()
          return
        }
        if (busy) return
        busy = true
        openButton.disabled = true
        try {
          const entry = vaults.addFolder(path)
          void switchTo(entry.id).catch((reason) => {
            fail(reason)
            busy = false
            openButton.disabled = false
          })
        } catch (reason) {
          fail(reason)
          busy = false
          openButton.disabled = false
        }
      })
      forms.append(folderForm)
    }

    const foot = document.createElement('p')
    foot.className = 'skein-vaults-foot'
    foot.textContent = '切换仓库会先保存当前编辑，再用全新的隔离环境载入目标仓库。'
    panel.append(head, list, forms, error, foot)
    panelEl = panel
    return panel
  }

  const openSurface = (): void => {
    const record = ensurePanelNode(true)
    if (!record) return
    openState = true
    stage?.setSurfaceHidden(record.id, false)
    stage?.refresh()
    panelEl?.focus()
  }

  const open = (): void => {
    if (stage?.isMounted && nodes) {
      openSurface()
      return
    }
    if (overlay) return
    const handle = ctx.screen.overlay({
      label: '仓库',
      className: 'skein-vaults-overlay',
      closeOnBackdrop: true,
      onClose: () => {
        if (overlay !== handle) return
        overlay = null
        panelEl = null
        openState = false
      },
    })
    overlay = handle
    handle.element.dataset.vaults = ''
    const element = createPanel(true)
    handle.element.append(element)
    openState = true
    element.focus()
  }

  const attachPanel = (host: HTMLElement, node: NodeRecord): void => {
    const open = readPanelOpen(node)
    if (open !== null) {
      panelNodeId = node.id
      openState = open
    }
    if (panelEl && panelEl.parentElement !== host) panelEl.remove()
    if (!panelEl) panelEl = createPanel(false)
    if (panelEl.parentElement !== host) host.append(panelEl)
    stage?.setSurfaceHidden(node.id, open !== true)
  }

  const detachPanel = (host: HTMLElement): void => {
    if (panelEl?.parentElement !== host) return
    panelEl.remove()
    panelEl = null
  }

  const setSurfaceRuntime = (runtime: PanelRuntime | undefined): void => {
    stage = runtime?.stage ?? null
    nodes = runtime?.nodes ?? null
    if (!nodes) return
    const existing = findPanelNode()
    if (!existing) return
    panelNodeId = existing.id
    openState = readPanelOpen(existing) === true
    stage?.setSurfaceHidden(existing.id, !openState)
  }

  async function switchTo(id: string): Promise<void> {
    if (busy) return
    busy = true
    try {
      await onSwitch(id)
    } catch (reason) {
      busy = false
      throw reason
    }
  }

  ctx.inject(['nodes', 'protocols', 'stage'], (sub) => {
    const runtimeNodes = (sub as unknown as { nodes: PanelNodes }).nodes
    const runtimeProtocols = (sub as unknown as { protocols: PanelProtocols }).protocols
    const runtimeStage = (sub as unknown as { stage: PanelStage }).stage
    setSurfaceRuntime({ nodes: runtimeNodes, stage: runtimeStage })
    sub.effect(() =>
      runtimeProtocols.registerOwner({
        id: PANEL_OWNER,
        resolve: (node) => (readPanelOpen(node) !== null ? PANEL_PROTOCOL : null),
      }),
    )
    sub.effect(() =>
      runtimeProtocols.registerProtocol(PANEL_OWNER, {
        id: PANEL_PROTOCOL,
        label: '仓库',
        roles: {
          surface: {
            surface: {
              order: 66,
              placement: { kind: 'box', x: 360, y: 130, w: 540, h: 600 },
              capabilities: {
                move: true,
                resize: true,
                dock: ['top', 'right', 'bottom', 'left'],
                minW: 340,
                minH: 320,
              },
              dragHandle: '.skein-vaults-head',
              applies: (node: NodeRecord) => readPanelOpen(node) !== null,
            },
            a11y: () => ({ label: '仓库' }),
            mount: (node: NodeRecord, context: { element: HTMLElement }) => {
              attachPanel(context.element, node)
              return {
                focus: () => panelEl?.focus(),
                destroy: () => detachPanel(context.element),
              }
            },
          },
        },
      }),
    )
    sub.effect(() => () => setSurfaceRuntime(undefined))
  })

  const unregister = ctx.commands.register(
    { plugin: 'vaults', name: 'switch' },
    () => open(),
    {
      label: '仓库',
      icon: '▤',
      placement: 'topbar',
      order: 5,
      description: '切换或新建仓库',
    },
  )

  return () => {
    unregister()
    close()
  }
}
