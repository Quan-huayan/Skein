import 'katex/dist/katex.min.css'
import { redo, undo } from '@codemirror/commands'
import { openSearchPanel } from '@codemirror/search'
import { EditorView as CodeMirror } from '@codemirror/view'
import type { Context } from 'cordis'
import { Service } from 'cordis'
import { EditSession, type SessionStatus, type SessionView } from './session.js'
import type {} from '@skein/plugin-note'
import type { NodeProtocolRole, SurfacePlacement } from '@skein/plugin-protocols'
import { noteData, titleOfPath } from '@skein/plugin-note'
import { hydrateMarkdown, renderMarkdown } from '@skein/plugin-text/markdown'
import { parseBlocks, snippet, type ParsedBlock } from '@skein/plugin-text/blocks'
import type { Draft, NoteView } from '@skein/plugin-text/contract'
import type { NodeData, NodeRecord, PointerState, ScreenOverlay } from '@skein/protocol'
import { NoteHostAdapter } from './host.js'
import { SessionPool } from './session-pool.js'
import {
  DeskSurface,
  type EditorDeskData,
  type EditorDeskPaneData,
  type EditorDeskRect,
  type EditorDockEdge,
  type EditorViewData,
} from './desk.js'

export type EditorMode = 'edit' | 'split' | 'preview'

export interface EditorService {
  /** 在屏幕层的浮动画板里打开 / 聚焦一篇笔记。 */
  open(noteId: string): Promise<void>
  close(noteId?: string): Promise<void>
  closeAll(): Promise<void>
  activeNoteId(): string | null
  modeOf(noteId: string): EditorMode | undefined
  setMode(noteId: string, mode: EditorMode): void
  /** 新建一个空的写作面板（新的 desk）；之后打开的笔记落在它里面。 */
  split(): Promise<void>
  /** 在 active desk 内把当前 pane 拆成两个 tab pane。 */
  splitPane(noteId?: string): Promise<void>
  deskCount(): number
  /** 该 desk 已挂载的表面 DOM；舞台 / 调试读取，未挂载时为空。 */
  deskSurface(nodeId: string): DeskSurface | undefined
  /** 复制当前 / 指定笔记的视图；两个视图共享 buffer、undo、dirty 与保存。 */
  duplicate(noteId?: string): Promise<void>
}

const STYLE_ID = 'skein-editor-style'
const CSS = `
.skein-editor-panel { position: absolute; z-index: 70; display: flex; flex-direction: column; overflow: hidden;
  pointer-events: auto; color: var(--skein-text, #dcddde); background: var(--skein-bg, #1e1e1e);
  border: 1px solid var(--skein-border-strong, #4a4a4a); border-radius: var(--skein-radius-l, 12px);
  box-shadow: var(--skein-shadow-3, 0 24px 70px rgba(0,0,0,.5));
  font: var(--skein-ui-size, 13px)/1.5 var(--skein-font-ui, system-ui, sans-serif);
  container-type: inline-size; }
.skein-editor-panel[hidden] { display: none; }
.skein-editor-panel.is-embedded { position: absolute; inset: 0; width: auto; height: auto; z-index: auto; }
.skein-editor-panel.is-dragging { box-shadow: 0 28px 80px rgba(0,0,0,.55); }
.skein-desk-panes { flex: 1; min-width: 0; min-height: 0; display: flex; }
.skein-desk-pane { position: relative; flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; container-type: inline-size; }
.skein-desk-pane + .skein-desk-pane { border-left: 1px solid var(--skein-border); }
.skein-desk-pane > .skein-editor-views { flex: 1; min-height: 0; }
.skein-desk-tabbar { cursor: grab; user-select: none; }
.skein-desk-tabbar:active { cursor: grabbing; }
.skein-desk-undock { position: absolute; top: 4px; right: 5px; z-index: 8; width: 24px; height: 24px; padding: 0; color: var(--skein-text-faint);
  background: transparent; border: 0; border-radius: var(--skein-radius-s); font: 14px/1 var(--skein-font-ui); cursor: pointer; }
.skein-editor-panel[data-dock] .skein-desk-pane:last-child .skein-desk-tabbar { padding-right: 28px; }
.skein-desk-undock:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-desk-undock[hidden] { display: none; }
.skein-desk-resize { position: absolute; right: 0; bottom: 0; z-index: 6; width: 14px; height: 14px; cursor: nwse-resize;
  touch-action: none; opacity: .5; background: linear-gradient(135deg, transparent 55%, var(--skein-border-strong) 56%,
  var(--skein-border-strong) 62%, transparent 63%); }
.skein-desk-resize:hover { opacity: .9; }
.skein-desk-resize[hidden] { display: none; }
.skein-desk-dock-resize { position: absolute; z-index: 6; touch-action: none; background: transparent; }
.skein-desk-dock-resize::after { content: ''; position: absolute; inset: 0; background: var(--skein-accent); opacity: 0;
  transition: opacity .12s ease; }
.skein-desk-dock-resize:hover::after { opacity: .45; }
.skein-desk-dock-resize[hidden] { display: none; }
.skein-editor-panel[data-dock="left"] { border-radius: 0; border-left: 0; border-top: 0; border-bottom: 0; }
.skein-editor-panel[data-dock="right"] { border-radius: 0; border-right: 0; border-top: 0; border-bottom: 0; }
.skein-editor-panel[data-dock="bottom"] { border-radius: 0; border-bottom: 0; border-left: 0; border-right: 0; }
.skein-editor-panel[data-dock="left"] .skein-desk-dock-resize { top: 0; right: 0; bottom: 0; width: 5px; cursor: ew-resize; }
.skein-editor-panel[data-dock="right"] .skein-desk-dock-resize { top: 0; left: 0; bottom: 0; width: 5px; cursor: ew-resize; }
.skein-editor-panel[data-dock="bottom"] .skein-desk-dock-resize { left: 0; right: 0; top: 0; height: 5px; cursor: ns-resize; }
.skein-desk-empty { position: absolute; inset: 35px 0 0 0; display: flex; align-items: center; justify-content: center;
  padding: 24px; color: var(--skein-text-faint); font-size: 12px; text-align: center; pointer-events: none; }
.skein-desk-empty[hidden] { display: none; }
.skein-dock-preview { position: absolute; z-index: 69; pointer-events: none; display: flex; align-items: center; justify-content: center;
  color: var(--skein-accent); background: var(--skein-accent-soft); border: 1px dashed var(--skein-accent); font-size: 12px; }
.skein-dock-preview[data-edge="left"] { left: 0; top: 0; bottom: 0; width: 34%; }
.skein-dock-preview[data-edge="right"] { right: 0; top: 0; bottom: 0; width: 34%; }
.skein-dock-preview[data-edge="bottom"] { left: 0; right: 0; bottom: 0; height: 34%; }
.skein-tab-ghost { position: fixed; z-index: 1000; pointer-events: none; padding: 6px 10px; color: var(--skein-text);
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-m);
  box-shadow: var(--skein-shadow-2); font: 12px/1.2 var(--skein-font-ui); opacity: .92; }
.skein-editor-tabs { flex: none; display: flex; align-items: stretch; height: 35px; overflow-x: auto;
  background: var(--skein-bg-alt, #1a1a1a); border-bottom: 1px solid var(--skein-border, #363636);
  scrollbar-width: none; }
.skein-editor-tabs::-webkit-scrollbar { display: none; }
.skein-editor-tab { flex: none; display: flex; align-items: center; max-width: 220px; color: var(--skein-text-muted, #b3b3b3);
  background: transparent; border-right: 1px solid var(--skein-border, #363636); }
.skein-editor-tab.is-active { color: var(--skein-text, #dcddde); background: var(--skein-bg, #1e1e1e);
  box-shadow: inset 0 2px 0 var(--skein-accent, #6ea8fe); }
.skein-editor-tab-main { min-width: 0; height: 100%; padding: 0 6px 0 13px; overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; color: inherit; background: transparent; border: 0; font: 12px/1 var(--skein-font-ui); cursor: pointer; }
.skein-editor-tab-close { flex: none; width: 22px; height: 22px; margin-right: 5px; padding: 0; color: var(--skein-text-faint, #999);
  background: transparent; border: 0; border-radius: var(--skein-radius-s, 4px); font: 13px/1 var(--skein-font-ui);
  cursor: pointer; opacity: .5; }
.skein-editor-tab:hover .skein-editor-tab-close, .skein-editor-tab.is-active .skein-editor-tab-close { opacity: 1; }
.skein-editor-tab-close:hover { color: var(--skein-text); background: var(--skein-bg-hover, rgba(255,255,255,.06)); }
.skein-editor-views { flex: 1; min-height: 0; display: flex; }
.skein-editor-view { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--skein-bg); }
.skein-editor-view[hidden] { display: none; }
.skein-editor-head { flex: none; display: flex; align-items: flex-start; gap: 12px; padding: 11px 14px 9px;
  background: var(--skein-bg, #1e1e1e); border-bottom: 1px solid var(--skein-border, #363636); }
.skein-editor-heading { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.skein-editor-title { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--skein-text);
  font-size: 14px; font-weight: 600; line-height: 1.3; letter-spacing: -.005em; }
.skein-editor-sub { display: flex; align-items: center; gap: 8px; min-width: 0; }
.skein-editor-path { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  padding: 0; color: var(--skein-text-faint, #999); background: transparent; border: 0; border-radius: var(--skein-radius-s);
  font: 11px/1.3 var(--skein-font-mono, ui-monospace, monospace); text-align: left; cursor: pointer; }
.skein-editor-path::before { content: '↳ '; opacity: .6; }
.skein-editor-path:hover { color: var(--skein-text); }
.skein-editor-path:focus-visible { outline: 2px solid var(--skein-accent); outline-offset: 2px; }
.skein-editor-path-input { min-width: 120px; max-width: 100%; height: 20px; box-sizing: border-box; padding: 0 5px;
  color: var(--skein-text); background: var(--skein-bg-input); border: 1px solid var(--skein-accent);
  border-radius: var(--skein-radius-s); outline: none; font: 11px/1.3 var(--skein-font-mono, ui-monospace, monospace); }
.skein-editor-status { flex: none; display: inline-flex; align-items: center; gap: 5px; color: var(--skein-text-faint);
  font-size: 11px; white-space: nowrap; }
.skein-editor-status::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; opacity: .8; }
.skein-editor-status[data-dirty="true"] { color: var(--skein-warning, #f0c674); }
.skein-editor-status[data-error="true"] { color: var(--skein-danger, #ff8f8f); }
.skein-editor-actions { flex: none; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; justify-content: flex-end; }
.skein-editor-modes { display: inline-flex; gap: 1px; padding: 2px; background: var(--skein-bg-alt, #1a1a1a);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m, 8px); }
.skein-editor-mode { height: 24px; padding: 0 9px; color: var(--skein-text-faint, #999); background: transparent;
  border: 0; border-radius: var(--skein-radius-s, 4px); font: 11px/1 var(--skein-font-ui); cursor: pointer; }
.skein-editor-mode:hover { color: var(--skein-text); }
.skein-editor-mode.is-active { color: var(--skein-text); background: var(--skein-bg-secondary, #262626);
  box-shadow: var(--skein-shadow-1); }
.skein-editor-icon { display: inline-flex; align-items: center; justify-content: center; width: 27px; height: 27px;
  color: var(--skein-text-muted, #b3b3b3); background: none; border: 1px solid transparent;
  border-radius: var(--skein-radius-s); font: 12px/1 var(--skein-font-ui); cursor: pointer; }
.skein-editor-icon:hover { color: var(--skein-text); background: var(--skein-bg-hover); border-color: var(--skein-border); }
.skein-editor-icon:disabled { opacity: .35; cursor: default; }
.skein-editor-save { height: 27px; padding: 0 11px; color: var(--skein-text-muted); background: transparent;
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s); font: 11.5px/1 var(--skein-font-ui);
  cursor: pointer; }
.skein-editor-save:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-editor-save.is-dirty { color: #fff; background: var(--skein-accent-fill, #3b6fd4); border-color: var(--skein-accent-fill, #3b6fd4); }
.skein-editor-save.is-dirty:hover { background: var(--skein-accent-fill-hover, #467ce0); }
.skein-editor-save:disabled { opacity: .45; cursor: default; }
.skein-editor-draft { flex: none; display: flex; align-items: center; gap: 10px; padding: 8px 14px;
  color: var(--skein-warning, #f0c674); background: var(--skein-warning-soft, rgba(240,198,116,.12));
  border-bottom: 1px solid var(--skein-warning, #f0c674); font-size: 11.5px; }
.skein-editor-draft-text { flex: 1; min-width: 0; }
.skein-editor-draft button { height: 24px; padding: 0 9px; color: inherit; background: transparent;
  border: 1px solid currentColor; border-radius: var(--skein-radius-s); font: 11px/1 var(--skein-font-ui); cursor: pointer; }
.skein-editor-draft button:hover { background: var(--skein-bg-hover); }
.skein-editor-body { position: relative; flex: 1; min-height: 0; display: flex; }
.skein-editor-pane { flex: 1; min-width: 0; min-height: 0; }
.skein-editor-pane[hidden] { display: none; }
.skein-editor-preview { flex: 1; min-width: 0; min-height: 0; overflow: auto; border-left: 1px solid var(--skein-border); }
.skein-editor-preview-body { max-width: 720px; margin: 0 auto; padding: 26px 34px 80px; color: var(--skein-text);
  font-family: var(--skein-font-text); font-size: var(--skein-text-size, 16px); line-height: 1.7; }
.skein-editor-cm { overflow: hidden; }
.skein-editor-cm .cm-editor { height: 100%; background: transparent; color: var(--skein-text); }
.skein-editor-cm .cm-scroller { overflow: auto; padding: 0 0 80px; font-family: var(--skein-font-text); font-size: var(--skein-text-size, 16px); line-height: 1.7; }
.skein-editor-cm .cm-content { max-width: 720px; margin: 0 auto; padding: 26px 34px 80px; caret-color: var(--skein-accent); }
.skein-editor-cm .cm-line { padding: 0 2px; }
.skein-editor-cm .cm-gutters { display: none; }
.skein-editor-cm .cm-activeLine { background: transparent; }
.skein-editor-cm .cm-selectionBackground, .skein-editor-cm ::selection { background: var(--skein-accent-soft) !important; }
.skein-editor-cm .cm-cursor, .skein-editor-cm .cm-dropCursor { border-left-color: var(--skein-accent); }
.skein-editor-cm .cm-panels { background: var(--skein-bg-alt); color: var(--skein-text); border-color: var(--skein-border); }
.skein-editor-cm .cm-search { display: flex; flex-wrap: wrap; gap: 4px; padding: 6px 8px; }
.skein-editor-cm .cm-search input, .skein-editor-cm .cm-search button { color: var(--skein-text); background: var(--skein-bg-input);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-s); padding: 3px 7px; font: 11.5px/1.4 var(--skein-font-ui); }
.skein-editor-cm .cm-search button { cursor: pointer; }
.skein-editor-cm .cm-search label { color: var(--skein-text-muted); font-size: 11px; }
.skein-editor-body[data-mode="split"] .skein-editor-preview { flex: 1 1 50%; }
.skein-editor-body[data-mode="split"] .skein-editor-cm { flex: 1 1 50%; }
.skein-editor-body[data-mode="preview"] .skein-editor-preview { border-left: 0; }
.skein-editor-role-preview { box-sizing: border-box; display: flex; flex-direction: column; gap: 6px; width: 100%; height: 100%;
  padding: 14px; color: var(--skein-text); background: var(--skein-bg-secondary); border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-m); overflow: hidden; }
.skein-editor-role-preview.skein-editor-role-dock { border-left: 3px solid var(--skein-accent); }
.skein-editor-role-preview.skein-editor-role-float, .skein-editor-role-preview.skein-editor-role-overlay {
  box-shadow: var(--skein-shadow-2); }
.skein-editor-role-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; font-weight: 600; }
.skein-editor-role-meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--skein-text-faint);
  font: 11px/1.4 var(--skein-font-mono); }
.skein-editor-blocks { flex: none; max-height: 38%; min-height: 0; overflow: auto; border-top: 1px solid var(--skein-border);
  background: var(--skein-bg-alt); }
.skein-editor-blocks[hidden] { display: none; }
.skein-editor-blocks-list { display: flex; flex-direction: column; gap: 2px; padding: 5px 8px 9px; }
.skein-editor-block { display: flex; align-items: center; gap: 6px; }
.skein-editor-block-main { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 2px;
  padding: 5px 8px; color: var(--skein-text); background: transparent; border: 0; border-radius: var(--skein-radius-s);
  text-align: left; cursor: pointer; }
.skein-editor-block-main:hover { background: var(--skein-bg-hover); }
.skein-editor-block-meta { color: var(--skein-text-faint); font-size: 9.5px; letter-spacing: .04em; text-transform: uppercase; }
.skein-editor-block-text { max-width: 100%; color: var(--skein-text-muted); font-size: 11.5px; line-height: 1.4;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.skein-editor-block-place { flex: none; height: 24px; padding: 0 9px; color: var(--skein-text-muted); background: transparent;
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s); font: 10.5px/1 var(--skein-font-ui); cursor: pointer; }
.skein-editor-block-place:hover:not(:disabled) { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-editor-block-place:disabled { opacity: .45; cursor: default; }
.skein-editor-blocks-empty { padding: 14px 12px; color: var(--skein-text-faint); font-size: 11.5px; }
.skein-editor-blocks-bar { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 3px 8px; border-top: 1px solid var(--skein-border); background: var(--skein-bg-alt); }
.skein-editor-blocks-toggle { display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 7px;
  color: var(--skein-text-muted); background: transparent; border: 0; border-radius: var(--skein-radius-s);
  font: 10px/1 var(--skein-font-ui); letter-spacing: .05em; text-transform: uppercase; cursor: pointer; }
.skein-editor-blocks-toggle:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-editor-blocks-count { display: inline-flex; align-items: center; justify-content: center; min-width: 17px; height: 17px;
  padding: 0 4px; color: var(--skein-accent); background: var(--skein-accent-soft); border: 1px solid var(--skein-accent-line);
  border-radius: 99px; font-size: 9px; letter-spacing: 0; }
.skein-editor-blocks-hint { color: var(--skein-text-faint); font-size: 10px; }

/* Markdown preview / live-preview blocks share the same pipeline output. */
.skein-editor-preview .skein-md-table-wrap, .cm-lp-block .skein-md-table-wrap { width: 100%; overflow-x: auto; margin: 0 0 1em; }
.skein-editor-preview table, .cm-lp-block table { border-collapse: collapse; width: 100%; margin: 0 0 1em; font-size: .92em; }
.skein-editor-preview th, .skein-editor-preview td, .cm-lp-block th, .cm-lp-block td { border: 1px solid var(--skein-border);
  padding: 6px 10px; text-align: left; vertical-align: top; }
.skein-editor-preview th, .cm-lp-block th { background: var(--skein-bg-secondary); color: var(--skein-text); font-weight: 600; }
.skein-editor-preview h1, .skein-editor-preview h2, .skein-editor-preview h3, .skein-editor-preview h4, .skein-editor-preview h5, .skein-editor-preview h6,
.cm-lp-block h1, .cm-lp-block h2, .cm-lp-block h3, .cm-lp-block h4, .cm-lp-block h5, .cm-lp-block h6 { margin: 1.4em 0 .6em; line-height: 1.3; color: var(--skein-text); font-weight: 650; letter-spacing: -.012em; }
.skein-editor-preview h1, .cm-lp-block h1 { font-size: 1.8em; }
.skein-editor-preview h2, .cm-lp-block h2 { font-size: 1.5em; }
.skein-editor-preview h3, .cm-lp-block h3 { font-size: 1.25em; }
.skein-editor-preview p, .cm-lp-block p { margin: 0 0 .9em; }
.skein-editor-preview ul, .skein-editor-preview ol, .cm-lp-block ul, .cm-lp-block ol { margin: 0 0 .9em; padding-left: 1.6em; }
.skein-editor-preview a, .cm-lp-block a { color: var(--skein-accent); text-decoration: none; }
.skein-editor-preview a:hover, .cm-lp-block a:hover { text-decoration: underline; }
.skein-editor-preview :not(pre) > code, .cm-lp-block :not(pre) > code { background: var(--skein-bg-secondary); border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-s); padding: .12em .35em; font: .86em/1.4 var(--skein-font-mono); color: var(--skein-text); }
.skein-editor-preview pre, .cm-lp-block pre { margin: 0 0 1em; background: var(--skein-bg-alt); border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-m); padding: 14px 16px; overflow: auto; line-height: 1.55; }
.skein-editor-preview pre code, .cm-lp-block pre code { border: 0; background: none; padding: 0; color: var(--skein-text); font-size: .86em; }
.skein-editor-preview blockquote, .cm-lp-block blockquote { margin: 0 0 1em; padding: .2em 0 .2em 1em; border-left: 3px solid var(--skein-border-strong);
  color: var(--skein-text-muted); }
.skein-editor-preview hr, .cm-lp-block hr { margin: 1.6em 0; border: 0; border-top: 1px solid var(--skein-border); }
.skein-md-task { accent-color: var(--skein-accent); margin: 0 7px 0 0; vertical-align: -1px; }
.skein-editor-preview li:has(.skein-md-task), .cm-lp-block li:has(.skein-md-task) { list-style: none; }
.skein-editor-preview li:has(.skein-md-task input:checked) { color: var(--skein-text-faint); text-decoration: line-through; }
.skein-editor-preview ul:has(.skein-md-task), .cm-lp-block ul:has(.skein-md-task) { padding-left: 18px; }
.skein-md-code { margin: 0 0 1em; background: var(--skein-bg-alt); border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-m); overflow: hidden; }
.skein-md-code-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 5px 8px 5px 12px;
  border-bottom: 1px solid var(--skein-border); background: var(--skein-bg-secondary); }
.skein-md-code-lang { color: var(--skein-text-faint); font: 10px/1.4 var(--skein-font-mono); letter-spacing: .06em; text-transform: uppercase; }
.skein-md-copy { flex: none; height: 22px; padding: 0 7px; color: var(--skein-text-muted); background: transparent;
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s); font: 10.5px/1 var(--skein-font-ui); cursor: pointer; }
.skein-md-copy:hover { color: var(--skein-text); background: var(--skein-bg-hover); border-color: var(--skein-border-strong); }
.skein-md-code pre { margin: 0; border: 0; border-radius: 0; padding: 12px 14px; background: transparent; }
.skein-md-code .hljs-comment, .skein-md-code .hljs-quote { color: var(--skein-text-faint); font-style: italic; }
.skein-md-code .hljs-keyword, .skein-md-code .hljs-selector-tag, .skein-md-code .hljs-literal, .skein-md-code .hljs-doctag,
.skein-md-code .hljs-section { color: var(--skein-accent); }
.skein-md-code .hljs-string, .skein-md-code .hljs-regexp, .skein-md-code .hljs-symbol, .skein-md-code .hljs-bullet,
.skein-md-code .hljs-addition { color: var(--skein-success); }
.skein-md-code .hljs-number, .skein-md-code .hljs-params { color: var(--skein-warning); }
.skein-editor-preview .skein-md-callout, .cm-lp-block .skein-md-callout { border: 1px solid var(--skein-accent-line); border-left: 4px solid var(--skein-accent);
  background: var(--skein-accent-soft); padding: 10px 14px; border-radius: var(--skein-radius-m); }
.skein-md-callout-head { display: flex; align-items: center; gap: 7px; margin: 0 0 6px; color: var(--skein-accent);
  font-size: 13px; font-weight: 650; letter-spacing: .01em; cursor: pointer; user-select: none; }
.skein-md-callout-head::before { content: 'i'; flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 15px; height: 15px; border: 1px solid currentColor; border-radius: 50%; font: 600 10px/1 var(--skein-font-ui); opacity: .8; }
.skein-md-callout[data-callout="warning"] .skein-md-callout-head::before { content: '!'; }
.skein-md-callout[data-callout="danger"] .skein-md-callout-head::before, .skein-md-callout[data-callout="error"] .skein-md-callout-head::before { content: '×'; }
.skein-md-callout[data-callout="tip"] .skein-md-callout-head::before, .skein-md-callout[data-callout="success"] .skein-md-callout-head::before { content: '✓'; }
.skein-md-callout[data-folded="true"] .skein-md-callout-body { display: none; }
.skein-md-callout[data-callout="warning"] { border-color: var(--skein-warning); background: var(--skein-warning-soft); }
.skein-md-callout[data-callout="warning"] .skein-md-callout-head { color: var(--skein-warning); }
.skein-md-callout[data-callout="danger"], .skein-md-callout[data-callout="error"] { border-color: var(--skein-danger); background: var(--skein-danger-soft); }
.skein-md-callout[data-callout="danger"] .skein-md-callout-head, .skein-md-callout[data-callout="error"] .skein-md-callout-head { color: var(--skein-danger); }
.skein-md-callout[data-callout="tip"], .skein-md-callout[data-callout="success"] { border-color: var(--skein-success); background: var(--skein-success-soft); }
.skein-md-callout[data-callout="tip"] .skein-md-callout-head, .skein-md-callout[data-callout="success"] .skein-md-callout-head { color: var(--skein-success); }
.skein-editor-preview .skein-md-image, .cm-lp-block .skein-md-image { display: block; max-width: 100%; height: auto; margin: 8px 0 14px;
  border-radius: var(--skein-radius-m); border: 1px solid var(--skein-border); }
.skein-md-image-missing { min-height: 36px; border-style: dashed; border-color: var(--skein-danger); }
.skein-md-embed { display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px; border-radius: var(--skein-radius-s);
  background: var(--skein-accent-soft); color: var(--skein-accent); border: 1px dashed var(--skein-accent-line); font-size: 12px; }
.skein-md-embed-block { margin: 6px 0 12px; padding: 2px 0 2px 12px; border-left: 2px solid var(--skein-border-strong); }
.skein-md-embed-block > :last-child { margin-bottom: 0; }
.skein-md-embed-block.is-missing { border-left-color: var(--skein-danger); color: var(--skein-danger); font-size: 12px; }
.skein-md-embed-note { border-left: 2px solid var(--skein-accent-line); padding: 2px 0 2px 12px; margin: 6px 0 12px; }
.skein-md-embed-title { color: var(--skein-text-faint); font-size: 11px; margin-bottom: 4px; }
.skein-md-wikilink { color: var(--skein-accent); border-bottom: 1px dashed var(--skein-accent-line); cursor: pointer; }
.skein-md-math-block { overflow-x: auto; margin: 0 0 1em; }
.skein-md-math-error { color: var(--skein-danger); }
.skein-md-mermaid { margin: 0 0 1em; border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); padding: 12px; background: var(--skein-bg-alt); }
.skein-md-mermaid::before { content: 'mermaid'; display: block; color: var(--skein-text-faint); font-size: 10px; text-transform: uppercase; letter-spacing: .06em; margin-bottom: 6px; }
.cm-lp-block { margin: 2px 0 14px; white-space: normal; }
.cm-lp-block > :first-child { margin-top: 0; }
.cm-lp-block > :last-child { margin-bottom: 0; }
.cm-lp-block pre { margin: 0; }
.cm-lp-block .skein-md-image { margin: 0; }

.skein-history-backdrop { align-items: center; }
.skein-history-panel { display: flex; flex-direction: column; width: min(760px, 94vw); max-height: 82vh; overflow: hidden;
  color: var(--skein-text); background: var(--skein-bg-secondary); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-l); box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.5 var(--skein-font-ui); }
.skein-history-head { display: flex; align-items: center; justify-content: space-between; padding: 13px 16px;
  border-bottom: 1px solid var(--skein-border); font-size: 14px; font-weight: 600; }
.skein-history-head button { color: var(--skein-text-muted); background: transparent; border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-m); padding: 5px 11px; font-size: 12px; cursor: pointer; }
.skein-history-head button:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-history-body { display: flex; min-height: 0; flex: 1; }
.skein-history-list { width: 240px; overflow: auto; border-right: 1px solid var(--skein-border); padding: 6px; display: flex; flex-direction: column; gap: 2px; }
.skein-history-item { display: flex; flex-direction: column; gap: 2px; width: 100%; text-align: left; padding: 8px 9px; color: var(--skein-text);
  background: none; border: 0; border-radius: var(--skein-radius-s); cursor: pointer; }
.skein-history-item:hover, .skein-history-item.is-active { background: var(--skein-bg-hover); }
.skein-history-item span { color: var(--skein-text-faint); font-size: 10.5px; }
.skein-history-preview { flex: 1; min-width: 0; overflow: auto; padding: 14px 16px; color: var(--skein-text-muted);
  font: 11.5px/1.65 var(--skein-font-mono); white-space: pre-wrap; overflow-wrap: anywhere; }
.skein-history-empty { padding: 22px 18px; color: var(--skein-text-faint); font-size: 12px; }
.skein-history-actions { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-top: 1px solid var(--skein-border); }
.skein-history-actions .skein-history-hint { flex: 1; color: var(--skein-text-faint); font-size: 11px; }
.skein-history-actions button { height: 30px; padding: 0 12px; color: var(--skein-text-muted); background: transparent;
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); font: 11.5px/1 var(--skein-font-ui); cursor: pointer; }
.skein-history-actions button:hover:not(:disabled) { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-history-actions button:disabled { opacity: .45; cursor: default; }
.skein-history-actions .is-primary { color: #fff; background: var(--skein-accent-fill); border-color: var(--skein-accent-fill); }
.skein-history-actions .is-primary:hover:not(:disabled) { background: var(--skein-accent-fill-hover); }
.skein-lightbox { background: rgba(0, 0, 0, .82); }
.skein-lightbox img { max-width: min(92vw, 1400px); max-height: 88vh; border-radius: var(--skein-radius-m); box-shadow: var(--skein-shadow-3); }
@media (max-width: 760px) {
    .skein-editor-head { flex-wrap: wrap; row-gap: 8px; padding: 10px 12px 9px; }
  .skein-editor-heading { flex-basis: 100%; }
  .skein-editor-actions { width: 100%; justify-content: flex-start; }
  .skein-editor-cm .cm-content, .skein-editor-preview-body { padding: 20px 20px 70px; }
}
@container (max-width: 500px) {
  .skein-desk-panes { flex-direction: column; }
  .skein-desk-pane + .skein-desk-pane { border-left: 0; border-top: 1px solid var(--skein-border); }
}
@container (max-width: 540px) {
  .skein-editor-head { flex-wrap: wrap; row-gap: 8px; padding: 10px 12px 9px; }
  .skein-editor-heading { flex-basis: 100%; }
  .skein-editor-actions { width: 100%; justify-content: flex-start; }
  .skein-editor-cm .cm-content, .skein-editor-preview-body { padding: 20px 20px 70px; }
}
@container (max-width: 380px) {
  .skein-editor-icon[title="拆分窗格"], .skein-editor-icon[title="新建面板"], .skein-editor-icon[title="复制视图"] { display: none; }
  .skein-editor-actions { gap: 2px; }
  .skein-editor-mode { padding: 0 7px; }
  .skein-editor-blocks-hint { display: none; }
}
`

let styleInjected = false
function injectStyle(): void {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

const formatTime = (at: number): string =>
  new Date(at).toLocaleString(undefined, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

const formatSize = (size: number): string => (size < 1024 ? `${size} B` : `${(size / 1024).toFixed(1)} KB`)

const iconButton = (glyph: string, title: string, action: () => void): HTMLButtonElement => {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'skein-editor-icon'
  button.textContent = glyph
  button.title = title
  button.setAttribute('aria-label', title)
  button.addEventListener('click', action)
  return button
}

interface EditorCallbacks {
  activate(noteId: string): void
  close(noteId: string): Promise<void>
  openNote(noteId: string): Promise<void>
  split(): Promise<void>
  splitPane(): Promise<void>
  duplicate(): Promise<void>
  placeBlock(block: ParsedBlock): Promise<void>
  rename(noteId: string, to: string): Promise<void>
  toast(message: string): void
}


function normalizeNotePath(input: string, current: string): string | null {
  let path = input.trim().replace(/\\/g, '/').replace(/^\/+/, '')
  if (!path) return null
  if (!path.toLowerCase().endsWith('.md')) path += '.md'
  if (!path.includes('/')) {
    const slash = current.lastIndexOf('/')
    path = (slash >= 0 ? current.slice(0, slash + 1) : '') + path
  }
  const parts = path.split('/')
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return null
  return path
}

class EditorInstance {
  readonly tab: HTMLElement
  readonly tabButton: HTMLButtonElement
  readonly tabLabel: HTMLSpanElement
  readonly container: HTMLElement
  private readonly ctx: Context
  private readonly adapter: NoteHostAdapter
  private readonly noteId: string
  private readonly callbacks: EditorCallbacks
  private readonly titleEl: HTMLElement
  private readonly pathEl: HTMLElement
  private readonly statusEl: HTMLElement
  private readonly saveBtn: HTMLButtonElement
  private readonly body: HTMLElement
  private readonly cmHost: HTMLElement
  private readonly previewWrap: HTMLElement
  private readonly preview: HTMLElement
  private readonly blocksDrawer: HTMLElement
  private readonly blocksList: HTMLElement
  private readonly blocksToggle: HTMLButtonElement
  private readonly blocksCount: HTMLElement
  private readonly modeButtons = new Map<EditorMode, HTMLButtonElement>()
  private session: EditSession | null = null
  private view: CodeMirror | null = null
  private sessionView: SessionView | null = null
  private unsubscribe: (() => void) | null = null
  private mode: EditorMode = 'edit'
  private draft: Draft | null = null
  private draftBanner: HTMLElement | null = null
  private previewTimer: ReturnType<typeof setTimeout> | null = null
  private blocksTimer: ReturnType<typeof setTimeout> | null = null
  private renameInput: HTMLInputElement | null = null
  private previewGeneration = 0
  private blocksOpen = false
  private disposed = false

  constructor(options: {
    ctx: Context
    adapter: NoteHostAdapter
    noteId: string
    tab: HTMLElement
    tabButton: HTMLButtonElement
    tabLabel: HTMLSpanElement
    container: HTMLElement
    callbacks: EditorCallbacks
  }) {
    this.ctx = options.ctx
    this.adapter = options.adapter
    this.noteId = options.noteId
    this.tab = options.tab
    this.tabButton = options.tabButton
    this.tabLabel = options.tabLabel
    this.container = options.container
    this.callbacks = options.callbacks

    const head = document.createElement('header')
    head.className = 'skein-editor-head'
    const heading = document.createElement('div')
    heading.className = 'skein-editor-heading'
    const title = document.createElement('h2')
    title.className = 'skein-editor-title'
    title.textContent = '笔记'
    const sub = document.createElement('div')
    sub.className = 'skein-editor-sub'
    const path = document.createElement('button')
    path.type = 'button'
    path.className = 'skein-editor-path'
    path.title = '点击重命名文件'
    path.addEventListener('click', () => this.beginRename())
    const status = document.createElement('span')
    status.className = 'skein-editor-status'
    status.textContent = '已打开'
    sub.append(path, status)
    heading.append(title, sub)

    const actions = document.createElement('div')
    actions.className = 'skein-editor-actions'
    const modes = document.createElement('div')
    modes.className = 'skein-editor-modes'
    modes.setAttribute('role', 'group')
    modes.setAttribute('aria-label', '编辑器模式')
    const labels: Array<[EditorMode, string]> = [
      ['edit', '编辑'],
      ['split', '分栏'],
      ['preview', '预览'],
    ]
    for (const [mode, label] of labels) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'skein-editor-mode'
      button.textContent = label
      button.setAttribute('aria-pressed', 'false')
      button.addEventListener('click', () => this.setMode(mode))
      this.modeButtons.set(mode, button)
      modes.append(button)
    }
    actions.append(modes)
    actions.append(
      iconButton('▥', '拆分窗格', () => {
        void this.callbacks.splitPane()
      }),
      iconButton('◫', '新建面板', () => {
        void this.callbacks.split()
      }),
      iconButton('⧉', '复制视图', () => {
        void this.callbacks.duplicate()
      }),
    )

    const undoBtn = iconButton('↶', '撤销（Mod-Z）', () => {
      if (this.view) undo(this.view)
    })
    const redoBtn = iconButton('↷', '重做（Mod-Shift-Z）', () => {
      if (this.view) redo(this.view)
    })
    const findBtn = iconButton('⌕', '查找替换（Mod-F）', () => {
      if (!this.view) return
      this.view.focus()
      openSearchPanel(this.view)
    })
    const historyBtn = iconButton('◷', '文件历史', () => {
      void this.openHistory()
    })
    const save = document.createElement('button')
    save.type = 'button'
    save.className = 'skein-editor-save'
    save.textContent = '保存'
    save.disabled = true
    save.addEventListener('click', () => {
      void this.save(true)
    })
    const close = iconButton('✕', '关闭编辑器', () => {
      void this.callbacks.close(this.noteId)
    })
    actions.append(undoBtn, redoBtn, findBtn, historyBtn, save, close)
    head.append(heading, actions)

    const body = document.createElement('div')
    body.className = 'skein-editor-body'
    body.dataset.mode = 'edit'
    const cmHost = document.createElement('div')
    cmHost.className = 'skein-editor-pane skein-editor-cm'
    const previewWrap = document.createElement('div')
    previewWrap.className = 'skein-editor-pane skein-editor-preview'
    previewWrap.hidden = true
    const preview = document.createElement('div')
    preview.className = 'skein-editor-preview-body skein-markdown'
    previewWrap.append(preview)
    body.append(cmHost, previewWrap)

    const blocksDrawer = document.createElement('div')
    blocksDrawer.className = 'skein-editor-blocks'
    blocksDrawer.hidden = true
    const blocksList = document.createElement('div')
    blocksList.className = 'skein-editor-blocks-list'
    blocksDrawer.append(blocksList)
    const blocksBar = document.createElement('div')
    blocksBar.className = 'skein-editor-blocks-bar'
    const blocksToggle = document.createElement('button')
    blocksToggle.type = 'button'
    blocksToggle.className = 'skein-editor-blocks-toggle'
    blocksToggle.setAttribute('aria-expanded', 'false')
    blocksToggle.title = 'Blocks 抽屉'
    const blocksTitle = document.createElement('span')
    blocksTitle.textContent = 'Blocks'
    const blocksCount = document.createElement('span')
    blocksCount.className = 'skein-editor-blocks-count'
    blocksCount.textContent = '0'
    blocksToggle.append(blocksTitle, blocksCount)
    blocksToggle.addEventListener('click', () => {
      this.blocksOpen = !this.blocksOpen
      blocksDrawer.hidden = !this.blocksOpen
      blocksToggle.setAttribute('aria-expanded', String(this.blocksOpen))
      if (this.blocksOpen) this.renderBlocks()
    })
    const blocksHint = document.createElement('span')
    blocksHint.className = 'skein-editor-blocks-hint'
    blocksHint.textContent = '放到画布'
    blocksBar.append(blocksToggle, blocksHint)

    this.container.append(head, body, blocksDrawer, blocksBar)
    this.titleEl = title
    this.pathEl = path
    this.statusEl = status
    this.saveBtn = save
    this.body = body
    this.cmHost = cmHost
    this.previewWrap = previewWrap
    this.preview = preview
    this.blocksDrawer = blocksDrawer
    this.blocksList = blocksList
    this.blocksToggle = blocksToggle
    this.blocksCount = blocksCount
  }

  async init(session: EditSession): Promise<void> {
    const note = this.adapter.note(this.noteId)
    if (!note) throw new Error(`笔记不存在：${this.noteId}`)
    this.tabLabel.textContent = note.title || titleOfPath(note.path)
    this.tabButton.title = note.path
    if (!session.state) throw new Error('编辑器会话没有初始化')
    this.session = session
    const view = new CodeMirror({ parent: this.cmHost, state: session.state })
    this.view = view
    const sessionView: SessionView = {
      get cm() {
        return view
      },
      adopt: (state) => {
        if (view.state !== state) view.setState(state)
      },
      status: (next) => {
        this.applyStatus(next)
      },
      saved: () => {
        this.refreshHeader()
      },
    }
    this.sessionView = sessionView
    session.attach(sessionView)
    this.unsubscribe = session.subscribe((event) => {
      if (event.type === 'status') this.applyStatus(event.status)
      else if (event.type === 'saved') this.refreshHeader()
      else if (event.type === 'change') {
        this.schedulePreview()
        this.scheduleBlocks()
      }
    })
    this.refreshHeader()
    this.renderBlocks()
    const draft = session.claimDraft()
    if (draft && draft.source !== session.state.doc.toString()) {
      this.draft = draft
      this.showDraftBanner()
    }
    this.setMode('edit')
    this.renderPreview()
    this.saveBtn.disabled = session.deleted
  }

  setMode(mode: EditorMode): void {
    this.mode = mode
    for (const [candidate, button] of this.modeButtons) {
      const active = candidate === mode
      button.classList.toggle('is-active', active)
      button.setAttribute('aria-pressed', String(active))
    }
    this.body.dataset.mode = mode
    this.cmHost.hidden = mode === 'preview'
    this.previewWrap.hidden = mode === 'edit'
    if (mode !== 'edit') this.renderPreview()
  }

  get currentMode(): EditorMode {
    return this.mode
  }

  private applyStatus(status: SessionStatus): void {
    this.statusEl.textContent = status.text
    this.statusEl.dataset.dirty = String(status.dirty)
    this.statusEl.dataset.error = String(status.error)
    this.saveBtn.classList.toggle('is-dirty', status.dirty)
  }

  refreshMeta(): void {
    this.refreshHeader()
  }

  private refreshHeader(): void {
    const note: NoteView | undefined = this.adapter.note(this.noteId)
    if (!note) return
    this.titleEl.textContent = note.title || titleOfPath(note.path)
    this.titleEl.title = note.title
    this.pathEl.textContent = note.path
    this.tabLabel.textContent = note.title || titleOfPath(note.path)
    this.saveBtn.disabled = this.session?.deleted === true
  }

  private beginRename(): void {
    const current = this.adapter.note(this.noteId)?.path
    if (!current || this.renameInput) return
    const input = document.createElement('input')
    input.className = 'skein-editor-path-input'
    input.type = 'text'
    input.value = current
    input.spellcheck = false
    input.setAttribute('aria-label', '笔记路径')
    this.renameInput = input
    this.pathEl.replaceWith(input)
    input.focus()
    input.select()
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        void this.commitRename()
      } else if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        this.cancelRename()
      }
    })
    input.addEventListener('blur', () => {
      void this.commitRename()
    })
  }

  private cancelRename(): void {
    const input = this.renameInput
    this.renameInput = null
    if (!input) return
    input.replaceWith(this.pathEl)
    this.refreshHeader()
  }

  private async commitRename(): Promise<void> {
    const input = this.renameInput
    const current = this.adapter.note(this.noteId)?.path
    if (!input || !current) return
    this.renameInput = null
    const next = normalizeNotePath(input.value, current)
    input.replaceWith(this.pathEl)
    if (!next || next === current) {
      this.pathEl.textContent = current
      return
    }
    try {
      await this.callbacks.rename(this.noteId, next)
      this.pathEl.textContent = next
      this.callbacks.toast('文件已重命名')
    } catch (error) {
      this.pathEl.textContent = current
      this.callbacks.toast(error instanceof Error ? error.message : '重命名失败')
    }
  }

  private scheduleBlocks(): void {
    if (this.blocksTimer !== null) clearTimeout(this.blocksTimer)
    this.blocksTimer = setTimeout(() => {
      this.blocksTimer = null
      this.renderBlocks()
    }, 160)
  }

  private renderBlocks(): void {
    const session = this.session
    if (!session?.state) return
    const blocks = parseBlocks(session.state.doc.toString())
    this.blocksCount.textContent = String(blocks.length)
    if (!this.blocksOpen) return
    this.blocksList.replaceChildren()
    if (blocks.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'skein-editor-blocks-empty'
      empty.textContent = '这篇笔记还没有可放置的块。'
      this.blocksList.append(empty)
      return
    }
    for (const block of blocks) {
      const row = document.createElement('div')
      row.className = 'skein-editor-block'
      const main = document.createElement('button')
      main.type = 'button'
      main.className = 'skein-editor-block-main'
      main.title = '跳转到这一块'
      const meta = document.createElement('span')
      meta.className = 'skein-editor-block-meta'
      meta.textContent = block.locator.heading || '文档开头'
      const text = document.createElement('span')
      text.className = 'skein-editor-block-text'
      text.textContent = snippet(block.text, 160)
      main.append(meta, text)
      main.addEventListener('click', () => this.revealLine(block.line))
      const place = document.createElement('button')
      place.type = 'button'
      place.className = 'skein-editor-block-place'
      place.textContent = '放置'
      place.title = '把这个块放到画布'
      place.addEventListener('click', (event) => {
        event.stopPropagation()
        place.disabled = true
        void this.callbacks.placeBlock(block).then(() => {
          place.disabled = false
          this.callbacks.toast('已放到画布')
        }).catch((error: unknown) => {
          place.disabled = false
          this.callbacks.toast(error instanceof Error ? error.message : '放置失败')
        })
      })
      row.append(main, place)
      this.blocksList.append(row)
    }
  }

  private revealLine(line: number): void {
    const session = this.session
    if (!session?.state || !this.view) return
    if (this.mode === 'preview') this.setMode('edit')
    const doc = session.state.doc
    const target = doc.line(Math.min(Math.max(1, line + 1), doc.lines))
    this.view.dispatch({
      selection: { anchor: target.from },
      effects: CodeMirror.scrollIntoView(target.from),
    })
    this.view.focus()
  }

  private schedulePreview(): void {
    if (this.mode === 'edit') return
    if (this.previewTimer !== null) clearTimeout(this.previewTimer)
    this.previewTimer = setTimeout(() => {
      this.previewTimer = null
      this.renderPreview()
    }, 100)
  }

  private renderPreview(): void {
    const session = this.session
    if (!session?.state) return
    const generation = ++this.previewGeneration
    const source = session.state.doc.toString()
    this.preview.innerHTML = renderMarkdown(source)
    void hydrateMarkdown(this.preview, {
      assetUrl: (src) => this.adapter.assets.url(src),
      openImage: (src) => this.openLightbox(src),
      toggleTask: (line, checked) => session.toggleTask(line, checked),
      openWikilink: (target) => {
        const id = this.adapter.resolveLink(target)
        if (!id) {
          this.callbacks.toast(`找不到笔记：${target}`)
          return
        }
        void this.callbacks.openNote(id)
      },
      embed: (target, depth) => this.adapter.embed(target, depth),
      calloutFolded: (key) => this.adapter.calloutFolded(this.noteId, key),
      toggleCallout: (key, folded) => {
        void this.adapter.setCalloutFolded(this.noteId, key, folded)
      },
    }).catch(() => undefined)
    if (generation !== this.previewGeneration) return
  }

  private openLightbox(src: string): void {
    const overlay = this.ctx.screen.overlay({
      label: '图片',
      className: 'skein-lightbox',
      closeOnBackdrop: true,
    })
    const image = document.createElement('img')
    image.alt = src
    overlay.element.append(image)
    void this.adapter.assets.url(src).then((url) => {
      if (url) image.src = url
    })
  }

  private showDraftBanner(): void {
    const draft = this.draft
    if (!draft) return
    const banner = document.createElement('div')
    banner.className = 'skein-editor-draft'
    banner.setAttribute('role', 'status')
    const text = document.createElement('span')
    text.className = 'skein-editor-draft-text'
    text.textContent = `发现 ${formatTime(draft.at)} 的未保存草稿`
    const restore = document.createElement('button')
    restore.type = 'button'
    restore.textContent = '恢复'
    restore.addEventListener('click', () => {
      if (!this.session) return
      this.session.replaceAll(draft.source)
      void this.adapter.drafts.clear(this.noteId)
      this.removeDraftBanner()
      this.callbacks.toast('已恢复草稿；保存后写入文件')
    })
    const discard = document.createElement('button')
    discard.type = 'button'
    discard.textContent = '丢弃'
    discard.addEventListener('click', () => {
      void this.adapter.drafts.clear(this.noteId)
      this.removeDraftBanner()
      this.callbacks.toast('已丢弃草稿')
    })
    banner.append(text, restore, discard)
    this.draftBanner = banner
    this.container.insertBefore(banner, this.body)
  }

  private removeDraftBanner(): void {
    this.draftBanner?.remove()
    this.draftBanner = null
    this.draft = null
  }

  private async save(force: boolean): Promise<void> {
    const session = this.session
    if (!session) return
    const saved = await session.save(force)
    if (!saved) this.callbacks.toast('保存失败')
    this.refreshHeader()
  }

  async flush(): Promise<void> {
    if (!this.session) return
    await this.session.flush().catch(() => false)
  }

  private async openHistory(): Promise<void> {
    if (this.disposed) return
    const versions = await this.adapter.historyVersions(this.noteId).catch(() => [])
    const overlay: ScreenOverlay = this.ctx.screen.overlay({
      label: '文件历史',
      className: 'skein-history-backdrop',
      closeOnBackdrop: true,
    })
    const panel = document.createElement('section')
    panel.className = 'skein-history-panel'
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', '文件历史')
    const head = document.createElement('header')
    head.className = 'skein-history-head'
    const heading = document.createElement('span')
    heading.textContent = '文件历史'
    const close = document.createElement('button')
    close.type = 'button'
    close.textContent = '关闭'
    close.addEventListener('click', () => overlay.close())
    head.append(heading, close)
    const body = document.createElement('div')
    body.className = 'skein-history-body'
    const list = document.createElement('div')
    list.className = 'skein-history-list'
    const preview = document.createElement('div')
    preview.className = 'skein-history-preview'
    preview.textContent = versions.length ? '选择左侧版本查看内容' : '还没有历史版本；保存后会自动留存。'
    body.append(list, preview)
    const actions = document.createElement('footer')
    actions.className = 'skein-history-actions'
    const hint = document.createElement('span')
    hint.className = 'skein-history-hint'
    hint.textContent = '恢复前会先为当前内容留存一版。'
    const restore = document.createElement('button')
    restore.type = 'button'
    restore.className = 'is-primary'
    restore.textContent = '恢复此版本'
    restore.disabled = true
    actions.append(hint, restore)
    panel.append(head, body, actions)
    overlay.element.append(panel)
    let active: { path: string; at: number; size: number } | null = null
    for (const version of versions) {
      const item = document.createElement('button')
      item.type = 'button'
      item.className = 'skein-history-item'
      const label = document.createElement('strong')
      label.textContent = formatTime(version.at)
      const detail = document.createElement('span')
      detail.textContent = formatSize(version.size)
      item.append(label, detail)
      item.addEventListener('click', () => {
        for (const other of list.querySelectorAll('.skein-history-item')) other.classList.remove('is-active')
        item.classList.add('is-active')
        active = version
        restore.disabled = false
        preview.textContent = '读取中…'
        void this.adapter.historyRead(version.path).then((source) => {
          preview.textContent = source ?? '读取失败'
        })
      })
      list.append(item)
    }
    restore.addEventListener('click', () => {
      if (!active || !this.session) return
      restore.disabled = true
      void this.adapter.restoreHistory(this.noteId, active.path).then(async (source) => {
        if (!this.session) return
        this.session.replaceAll(source)
        const current = await this.adapter.readNote(this.noteId)
        if (current) {
          this.session.baseHash = current.hash
          this.session.dirty = false
        }
        this.applyStatus({ text: '已恢复', dirty: false, error: false })
        this.refreshHeader()
        overlay.close()
        this.callbacks.toast('已恢复历史版本')
      }).catch((error: unknown) => {
        restore.disabled = false
        this.callbacks.toast(error instanceof Error ? error.message : '恢复失败')
      })
    })
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (this.previewTimer !== null) clearTimeout(this.previewTimer)
    if (this.blocksTimer !== null) clearTimeout(this.blocksTimer)
    this.unsubscribe?.()
    this.unsubscribe = null
    if (this.session && this.sessionView) this.session.detach(this.sessionView)
    this.view?.destroy()
    this.view = null
    this.session = null
    this.container.remove()
    this.tab.remove()
  }
}

const EDITOR_OWNER = 'editor'
const DESK_KIND = 'desk'
const VIEW_KIND = 'view'

const asObject = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const readRect = (value: unknown): EditorDeskRect | null => {
  const record = asObject(value)
  if (!record) return null
  const { x, y, w, h } = record
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof w !== 'number' ||
    typeof h !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(w) ||
    !Number.isFinite(h)
  ) {
    return null
  }
  return { x, y, w, h }
}

const readDock = (value: unknown): EditorDeskData['dock'] | undefined => {
  const record = asObject(value)
  if (!record) return undefined
  const edge = record.edge
  const size = record.size
  if (edge !== 'left' && edge !== 'right' && edge !== 'bottom') return undefined
  if (typeof size !== 'number' || !Number.isFinite(size)) return undefined
  return { edge, size }
}

const newPaneId = (): string => `pane-${globalThis.crypto.randomUUID().slice(0, 8)}`

const readPaneData = (
  value: unknown,
  fallbackId: string,
  legacy?: { views: unknown; active: unknown },
): EditorDeskPaneData | null => {
  const record = asObject(value)
  if (!record && !legacy) return null
  const id = record && typeof record.id === 'string' && record.id ? record.id : fallbackId
  const rawViews = record?.views ?? legacy?.views
  if (!Array.isArray(rawViews)) return null
  const views = rawViews.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0)
  const rawActive = record?.active ?? legacy?.active
  const active = typeof rawActive === 'string' && views.includes(rawActive) ? rawActive : null
  return { id, views, active }
}

const readDeskData = (record: NodeRecord | null): EditorDeskData | null => {
  if (!record || record.owner !== EDITOR_OWNER) return null
  const data = asObject(record.data)
  if (!data || data.kind !== DESK_KIND) return null
  const rect = readRect(data.rect)
  if (!rect) return null
  let panes: EditorDeskPaneData[] = []
  if (Array.isArray(data.panes)) {
    panes = data.panes
      .map((entry, index) => readPaneData(entry, `${record.id}-pane-${index}`))
      .filter((pane): pane is EditorDeskPaneData => pane !== null)
  } else if (Array.isArray(data.views)) {
    // 旧版本 desk 只有单个 views 数组；启动时直接迁成单 pane。
    const legacy = readPaneData(undefined, `${record.id}-pane-1`, {
      views: data.views,
      active: data.active,
    })
    if (legacy) panes = [legacy]
  }
  if (panes.length === 0) panes = [{ id: `${record.id}-pane-1`, views: [], active: null }]
  const dock = readDock(data.dock)
  return {
    kind: DESK_KIND,
    ...(typeof data.name === 'string' && data.name ? { name: data.name } : {}),
    panes,
    rect,
    ...(dock ? { dock } : {}),
  }
}

const readViewData = (record: NodeRecord | null): EditorViewData | null => {
  if (!record || record.owner !== EDITOR_OWNER) return null
  const data = asObject(record.data)
  if (!data || data.kind !== VIEW_KIND || typeof data.note !== 'string' || !data.note) return null
  return { kind: VIEW_KIND, note: data.note }
}

interface ViewEntry {
  viewId: string
  noteId: string
  deskId: string
  paneId: string
  instance: EditorInstance
}

interface DeskEntry {
  id: string
  surface: DeskSurface
  data: EditorDeskData
}

interface BlockProvider {
  create(noteId: string, block: ParsedBlock): NodeRecord
}

interface StageVisibility {
  setSurfaceHidden(nodeId: string, hidden: boolean): void
}

export class EditorServiceImpl extends Service implements EditorService {
  private readonly adapter: NoteHostAdapter
  private readonly pool: SessionPool
  private readonly views = new Map<string, ViewEntry>()
  private readonly noteViews = new Map<string, Set<string>>()
  private readonly pending = new Map<string, Promise<void>>()
  private readonly desks = new Map<string, DeskEntry>()
  private readonly activePane = new Map<string, string>()
  private readonly suppressTabClick = new Set<string>()
  private activeViewId: string | null = null
  private activeDeskId: string | null = null
  private workbench: { place(nodeId: string): unknown } | undefined
  private blocks: BlockProvider | undefined
  private stage: StageVisibility | undefined

  constructor(ctx: Context) {
    super(ctx, 'editor')
    this.adapter = new NoteHostAdapter(ctx.noteNodes)
    this.pool = new SessionPool(ctx, this.adapter, ctx.screen)
  }

  private callbacksFor(viewId: string): EditorCallbacks {
    return {
      activate: () => {
        this.activateView(viewId)
      },
      close: () => this.closeView(viewId),
      openNote: (noteId) => this.open(noteId),
      split: () => this.split(),
      splitPane: () => this.splitPaneForView(viewId),
      duplicate: () => this.duplicateView(viewId),
      placeBlock: (block) => this.placeBlockForView(viewId, block),
      rename: (noteId, to) => this.renameNote(noteId, to),
      toast: (message) => this.ctx.screen.toast(message),
    }
  }

  private viewForNote(noteId: string): string | undefined {
    const candidates = this.noteViews.get(noteId)
    if (!candidates || candidates.size === 0) return undefined
    const activeDesk = this.activeDeskId ? this.desks.get(this.activeDeskId) : undefined
    const inActiveDesk = activeDesk ? this.deskViewIds(activeDesk.data).find((viewId) => candidates.has(viewId)) : undefined
    if (inActiveDesk) return inActiveDesk
    const activeNote = this.activeViewId ? this.views.get(this.activeViewId)?.noteId : undefined
    if (activeNote === noteId && this.activeViewId) return this.activeViewId
    return candidates.values().next().value as string | undefined
  }

  setWorkbench(workbench: { place(nodeId: string): unknown } | undefined): void {
    this.workbench = workbench
  }

  setStage(stage: StageVisibility | undefined): void {
    this.stage = stage
    this.refreshDeskVisibility()
  }

  /** 舞台通过 surface role 取这个 desk 已经挂好的 DOM；无则返回 null 由舞台重试。 */
  deskSurface(nodeId: string): DeskSurface | undefined {
    return this.desks.get(nodeId)?.surface
  }

  /** 舞台是几何真相；desk 数据只镜像最终 placement，供列表 / 整理等旧逻辑读取。 */
  applySurfacePlacement(deskId: string, placement: SurfacePlacement): void {
    const entry = this.desks.get(deskId)
    if (!entry) return
    if (placement.kind === 'box') {
      const { dock: _dock, ...rest } = entry.data
      this.updateDeskData(deskId, {
        ...rest,
        rect: { x: placement.x, y: placement.y, w: placement.w, h: placement.h },
      })
    } else if (placement.kind === 'dock') {
      if (placement.edge !== 'left' && placement.edge !== 'right' && placement.edge !== 'bottom') return
      this.updateDeskData(deskId, {
        ...entry.data,
        dock: { edge: placement.edge, size: placement.size },
      })
    }
  }

  setBlocks(blocks: BlockProvider | undefined): void {
    this.blocks = blocks
  }

  private async placeBlockForView(viewId: string, block: ParsedBlock): Promise<void> {
    const entry = this.views.get(viewId)
    if (!entry) return
    if (!this.blocks) {
      this.ctx.screen.toast('Blocks 插件未启用')
      return
    }
    this.blocks.create(entry.noteId, block)
  }

  private async renameNote(noteId: string, to: string): Promise<void> {
    await this.ctx.noteNodes.rename(noteId, to)
    await this.adapter.prime(noteId)
    for (const view of this.views.values()) {
      if (view.noteId === noteId) view.instance.refreshMeta()
    }
  }

  private viewport(): { w: number; h: number } {
    const host = typeof document === 'undefined' ? null : this.ctx.screen.host()
    return {
      w: host?.clientWidth || 1440,
      h: host?.clientHeight || 900,
    }
  }

  private defaultRect(width = 680): EditorDeskRect {
    const { w, h } = this.viewport()
    const deskWidth = Math.min(width, Math.max(280, w - 80))
    return {
      x: Math.max(8, w - deskWidth - 24),
      y: 60,
      w: deskWidth,
      h: Math.max(260, h - 94),
    }
  }

  private attachDesk(deskId: string, data: EditorDeskData): DeskEntry {
    injectStyle()
    const host = this.ctx.screen.host()
    if (!host) throw new Error('screen host 不可用')
    const surface = new DeskSurface({
      host,
      pointer: this.ctx.pointer,
      deskId,
      data,
      onFocus: (id) => this.focusDesk(id),
      onFocusPane: (id, paneId) => this.focusPane(id, paneId),
      onChange: (id, patch) => this.changeDesk(id, patch),
      onDock: (id, edge) => this.dockDesk(id, edge),
      onUndock: (id) => this.undockDesk(id),
    })
    const entry: DeskEntry = { id: deskId, surface, data }
    this.desks.set(deskId, entry)
    surface.setData(data)
    return entry
  }

  private createDesk(rect: EditorDeskRect): DeskEntry {
    const data: EditorDeskData = {
      kind: DESK_KIND,
      panes: [{ id: newPaneId(), views: [], active: null }],
      rect,
    }
    const record = this.ctx.nodes.spawn(EDITOR_OWNER, data as unknown as NodeData)
    const entry = this.attachDesk(record.id, data)
    this.activePane.set(record.id, data.panes[0]!.id)
    return entry
  }

  private deskViewIds(desk: EditorDeskData): string[] {
    return desk.panes.flatMap((pane) => pane.views)
  }

  private activePaneIdOf(deskId: string, desk: EditorDeskData): string {
    const stored = this.activePane.get(deskId)
    if (stored && desk.panes.some((pane) => pane.id === stored)) return stored
    return desk.panes[0]!.id
  }

  private ensureDesk(): DeskEntry {
    if (this.activeDeskId) {
      const active = this.desks.get(this.activeDeskId)
      if (active) return active
    }
    const first = this.desks.values().next().value as DeskEntry | undefined
    if (first) return first
    const created = this.createDesk(this.defaultRect())
    this.activeDeskId = created.id
    this.refreshDeskVisibility()
    return created
  }

  async restore(): Promise<void> {
    if (this.desks.size > 0) return
    const records = this.ctx.nodes.list(EDITOR_OWNER)
    for (const record of records) {
      const data = readDeskData(record)
      if (data) this.attachDesk(record.id, data)
    }
    for (const desk of [...this.desks.values()]) {
      const panes: EditorDeskPaneData[] = []
      let changed = false
      for (const pane of desk.data.panes) {
        const keep: string[] = []
        for (const viewId of pane.views) {
          const viewData = readViewData(this.ctx.nodes.get(viewId))
          if (!viewData || !this.ctx.noteNodes.get(viewData.note)) {
            this.ctx.nodes.remove(viewId, EDITOR_OWNER)
            changed = true
            continue
          }
          try {
            await this.mountView(viewId, viewData.note, desk.id, pane.id)
            keep.push(viewId)
          } catch {
            this.ctx.nodes.remove(viewId, EDITOR_OWNER)
            changed = true
          }
        }
        const active = pane.active && keep.includes(pane.active) ? pane.active : keep[0] ?? null
        if (active !== pane.active || keep.length !== pane.views.length) changed = true
        panes.push({ id: pane.id, views: keep, active })
      }
      if (changed) this.updateDeskData(desk.id, { ...desk.data, panes })
      else this.applyDeskActive(desk.id)
    }
    for (const desk of this.desks.values()) {
      const withActive = desk.data.panes.find((pane) => pane.active)
      this.activePane.set(desk.id, withActive?.id ?? desk.data.panes[0]!.id)
    }
    const first =
      [...this.desks.values()].find((desk) => this.deskViewIds(desk.data).length > 0) ??
      [...this.desks.values()][0]
    if (first) {
      this.activeDeskId = first.id
      const activeView = first.data.panes.find((pane) => pane.id === this.activePane.get(first.id))?.active
      if (activeView) this.activateView(activeView, false)
      else this.applyDeskActive(first.id)
    }
    this.refreshDeskVisibility()
  }

  async split(): Promise<void> {
    if (typeof document === 'undefined') return
    const active = this.activeDeskId ? this.desks.get(this.activeDeskId) : undefined
    const { w, h } = this.viewport()
    const width = Math.min(560, Math.max(280, w - 80))
    const height = active && !active.data.dock ? active.data.rect.h : Math.max(260, h - 94)
    const x =
      active && !active.data.dock
        ? Math.max(8, active.data.rect.x - width - 12)
        : Math.max(8, w - width - 24)
    const desk = this.createDesk({
      x,
      y: active && !active.data.dock ? active.data.rect.y : 60,
      w: width,
      h: height,
    })
    this.activeDeskId = desk.id
    this.activeViewId = null
    this.refreshDeskVisibility()
    desk.surface.focus()
  }

  async splitPane(noteId?: string): Promise<void> {
    if (typeof document === 'undefined') return
    const viewId = noteId ? this.viewForNote(noteId) : this.activeViewId
    if (viewId) {
      await this.splitPaneForView(viewId)
      return
    }
    const desk = this.activeDeskId ? this.desks.get(this.activeDeskId) : this.ensureDesk()
    if (!desk) return
    this.createPaneInDesk(desk.id, this.activePaneIdOf(desk.id, desk.data))
  }

  private async splitPaneForView(viewId: string): Promise<void> {
    const entry = this.views.get(viewId)
    if (!entry) return
    this.createPaneInDesk(entry.deskId, entry.paneId)
  }

  private createPaneInDesk(deskId: string, paneId: string): void {
    const desk = this.desks.get(deskId)
    if (!desk) return
    const index = desk.data.panes.findIndex((pane) => pane.id === paneId)
    if (index < 0) return
    const pane: EditorDeskPaneData = { id: newPaneId(), views: [], active: null }
    const panes = [...desk.data.panes.slice(0, index + 1), pane, ...desk.data.panes.slice(index + 1)]
    this.updateDeskData(deskId, { ...desk.data, panes })
    this.activeDeskId = deskId
    this.activePane.set(deskId, pane.id)
    this.activeViewId = null
    this.applyDeskActive(deskId)
    this.refreshDeskVisibility()
  }

  deskCount(): number {
    return this.desks.size
  }

  private async createView(noteId: string, deskId: string, paneId?: string): Promise<string> {
    const desk = this.desks.get(deskId)
    if (!desk) throw new Error(`desk 不存在：${deskId}`)
    const targetPane = paneId ?? this.activePaneIdOf(deskId, desk.data)
    const viewRecord = this.ctx.nodes.spawn(EDITOR_OWNER, {
      kind: VIEW_KIND,
      note: noteId,
    } satisfies EditorViewData as NodeData)
    try {
      await this.mountView(viewRecord.id, noteId, deskId, targetPane)
    } catch (error) {
      this.ctx.nodes.remove(viewRecord.id, EDITOR_OWNER)
      throw error
    }
    return viewRecord.id
  }

  private async mountView(viewId: string, noteId: string, deskId: string, paneId: string): Promise<void> {
    const desk = this.desks.get(deskId)
    if (!desk) throw new Error(`desk 不存在：${deskId}`)
    const pane = desk.surface.pane(paneId)
    if (!pane) throw new Error(`pane 不存在：${paneId}`)
    const note = this.ctx.noteNodes.get(noteId)
    if (!note) throw new Error(`笔记不存在：${noteId}`)
    const session = await this.pool.acquire(noteId)
    const tab = document.createElement('div')
    tab.className = 'skein-editor-tab'
    const tabButton = document.createElement('button')
    tabButton.type = 'button'
    tabButton.className = 'skein-editor-tab-main'
    tabButton.setAttribute('role', 'tab')
    tabButton.setAttribute('aria-selected', 'false')
    tabButton.textContent = '笔记'
    const tabLabel = document.createElement('span')
    tabLabel.textContent = '笔记'
    tabButton.replaceChildren(tabLabel)
    const tabClose = document.createElement('button')
    tabClose.type = 'button'
    tabClose.className = 'skein-editor-tab-close'
    tabClose.textContent = '×'
    tabClose.setAttribute('aria-label', '关闭标签页')
    // 标签条的 ARIA 只能拥有 tab；关闭是鼠标快捷入口，键盘 / 读屏走编辑器头部的「关闭编辑器」。
    tabClose.setAttribute('aria-hidden', 'true')
    tabClose.tabIndex = -1
    tab.append(tabButton, tabClose)

    const container = document.createElement('div')
    container.className = 'skein-editor-view'
    container.hidden = true
    pane.addTab(tab)
    pane.addView(container)

    const instance = new EditorInstance({
      ctx: this.ctx,
      adapter: this.adapter,
      noteId,
      tab,
      tabButton,
      tabLabel,
      container,
      callbacks: this.callbacksFor(viewId),
    })
    try {
      await instance.init(session)
    } catch (error) {
      pane.removeTab(tab)
      pane.removeView(container)
      instance.dispose()
      this.pool.release(noteId)
      throw error
    }
    tabButton.addEventListener('click', () => {
      if (this.suppressTabClick.delete(viewId)) return
      this.activateView(viewId)
    })
    tabClose.addEventListener('click', () => {
      void this.closeView(viewId)
    })
    tab.addEventListener('pointerdown', (event) => this.beginTabDrag(viewId, noteId, event))
    this.views.set(viewId, { viewId, noteId, deskId, paneId, instance })
    const noteViewSet = this.noteViews.get(noteId) ?? new Set<string>()
    noteViewSet.add(viewId)
    this.noteViews.set(noteId, noteViewSet)
    const panes = desk.data.panes.map((candidate) =>
      candidate.id === paneId
        ? {
            ...candidate,
            views: candidate.views.includes(viewId) ? candidate.views : [...candidate.views, viewId],
            active: viewId,
          }
        : candidate,
    )
    this.activePane.set(deskId, paneId)
    this.updateDeskData(deskId, { ...desk.data, panes })
    this.applyDeskActive(deskId)
  }

  async open(noteId: string): Promise<void> {
    if (typeof document === 'undefined') return
    const existing = this.viewForNote(noteId)
    if (existing) {
      this.activateView(existing)
      return
    }
    const pending = this.pending.get(noteId)
    if (pending) {
      await pending
      const opened = this.viewForNote(noteId)
      if (opened) this.activateView(opened)
      return
    }
    const task = this.createViewInActiveDesk(noteId)
    this.pending.set(noteId, task)
    try {
      await task
    } finally {
      if (this.pending.get(noteId) === task) this.pending.delete(noteId)
    }
  }

  private async createViewInActiveDesk(noteId: string): Promise<void> {
    const desk = this.ensureDesk()
    this.activeDeskId = desk.id
    const paneId = this.activePaneIdOf(desk.id, desk.data)
    const viewId = await this.createView(noteId, desk.id, paneId)
    this.activateView(viewId)
  }

  async duplicate(noteId?: string): Promise<void> {
    if (typeof document === 'undefined') return
    const viewId = noteId ? this.viewForNote(noteId) : this.activeViewId
    if (!viewId) return
    await this.duplicateView(viewId)
  }

  private async duplicateView(viewId: string): Promise<void> {
    const entry = this.views.get(viewId)
    if (!entry) return
    const copy = await this.createView(entry.noteId, entry.deskId, entry.paneId)
    this.activateView(copy)
  }

  private findNoteId(viewId: string | null): string | null {
    return viewId ? this.views.get(viewId)?.noteId ?? null : null
  }

  activeNoteId(): string | null {
    return this.findNoteId(this.activeViewId)
  }

  modeOf(noteId: string): EditorMode | undefined {
    const viewId = this.viewForNote(noteId)
    return viewId ? this.views.get(viewId)?.instance.currentMode : undefined
  }

  setMode(noteId: string, mode: EditorMode): void {
    const viewId = this.viewForNote(noteId)
    if (viewId) this.views.get(viewId)?.instance.setMode(mode)
  }

  activeInstance(): { noteId: string; mode: EditorMode; element: HTMLElement; session: EditSession | null } | null {
    const entry = this.activeViewId ? this.views.get(this.activeViewId) : undefined
    if (!entry) return null
    return {
      noteId: entry.noteId,
      mode: entry.instance.currentMode,
      element: entry.instance.container,
      session: (entry.instance as unknown as { session: EditSession | null }).session,
    }
  }

  private updateDeskData(deskId: string, data: EditorDeskData): void {
    const entry = this.desks.get(deskId)
    if (!entry) return
    entry.data = data
    this.ctx.nodes.update(deskId, EDITOR_OWNER, data as unknown as NodeData)
    entry.surface.setData(data)
    this.refreshDeskVisibility()
  }

  private changeDesk(deskId: string, patch: { rect?: EditorDeskRect; dock?: EditorDeskData['dock'] }): void {
    const entry = this.desks.get(deskId)
    if (!entry) return
    const next: EditorDeskData = {
      ...entry.data,
      ...(patch.rect ? { rect: patch.rect } : {}),
      ...(patch.dock ? { dock: patch.dock } : {}),
    }
    this.updateDeskData(deskId, next)
  }

  private dockDesk(deskId: string, edge: EditorDockEdge): void {
    const entry = this.desks.get(deskId)
    if (!entry) return
    const occupied = [...this.desks.values()].find(
      (candidate) => candidate.id !== deskId && candidate.data.dock?.edge === edge,
    )
    if (occupied) {
      const targetPaneId = this.activePaneIdOf(occupied.id, occupied.data)
      for (const viewId of this.deskViewIds(entry.data)) this.moveView(viewId, occupied.id, targetPaneId)
      this.removeDesk(deskId)
      return
    }
    const { w, h } = this.viewport()
    const size =
      edge === 'bottom'
        ? Math.min(280, Math.max(220, h - 200))
        : Math.min(520, Math.max(320, w - 200))
    this.updateDeskData(deskId, { ...entry.data, dock: { edge, size } })
    this.activeDeskId = deskId
  }

  private undockDesk(deskId: string): void {
    const entry = this.desks.get(deskId)
    if (!entry || !entry.data.dock) return
    const hostRect = this.ctx.screen.host()?.getBoundingClientRect()
    const rect = entry.surface.element.getBoundingClientRect()
    const width = Math.round(rect.width || 680)
    const height = Math.round(rect.height || 560)
    const fallback = this.defaultRect(width)
    const nextRect: EditorDeskRect = {
      x: hostRect ? Math.max(8, Math.round(rect.left - hostRect.left)) : fallback.x,
      y: hostRect ? Math.max(8, Math.round(rect.top - hostRect.top)) : fallback.y,
      w: Math.max(280, width),
      h: Math.max(220, height),
    }
    const { dock: _dock, ...rest } = entry.data
    this.updateDeskData(deskId, { ...rest, rect: nextRect })
  }

  private removeDesk(deskId: string): void {
    const entry = this.desks.get(deskId)
    if (!entry) return
    if (this.deskViewIds(entry.data).length > 0) return
    entry.surface.dispose()
    this.desks.delete(deskId)
    this.activePane.delete(deskId)
    this.ctx.nodes.remove(deskId, EDITOR_OWNER)
    if (this.activeDeskId === deskId) {
      const next = [...this.desks.values()][0]
      this.activeDeskId = next?.id ?? null
    }
    if (this.activeViewId && !this.views.has(this.activeViewId)) this.activeViewId = null
    this.refreshDeskVisibility()
  }

  private focusDesk(deskId: string): void {
    const desk = this.desks.get(deskId)
    if (!desk) return
    this.activeDeskId = deskId
    const paneId = this.activePaneIdOf(deskId, desk.data)
    this.activePane.set(deskId, paneId)
    const pane = desk.data.panes.find((candidate) => candidate.id === paneId)
    if (pane?.active) this.activateView(pane.active, false)
    else this.activeViewId = null
    this.applyDeskActive(deskId)
    this.refreshDeskVisibility()
  }

  private focusPane(deskId: string, paneId: string): void {
    const desk = this.desks.get(deskId)
    if (!desk) return
    const pane = desk.data.panes.find((candidate) => candidate.id === paneId)
    if (!pane) return
    this.activeDeskId = deskId
    this.activePane.set(deskId, paneId)
    this.activeViewId = pane.active
    this.applyDeskActive(deskId)
    this.refreshDeskVisibility()
  }

  private activateNote(noteId: string): void {
    const viewId = this.viewForNote(noteId)
    if (viewId) this.activateView(viewId)
  }

  private activateView(viewId: string, persist = true): void {
    const entry = this.views.get(viewId)
    if (!entry) return
    const desk = this.desks.get(entry.deskId)
    if (!desk) return
    this.activeViewId = viewId
    this.activeDeskId = entry.deskId
    this.activePane.set(entry.deskId, entry.paneId)
    const pane = desk.data.panes.find((candidate) => candidate.id === entry.paneId)
    if (pane && pane.active !== viewId) {
      const panes = desk.data.panes.map((candidate) =>
        candidate.id === entry.paneId ? { ...candidate, active: viewId } : candidate,
      )
      if (persist) this.updateDeskData(entry.deskId, { ...desk.data, panes })
      else desk.data = { ...desk.data, panes }
    }
    this.applyDeskActive(entry.deskId)
    this.refreshDeskVisibility()
  }

  private applyDeskActive(deskId: string): void {
    const desk = this.desks.get(deskId)
    if (!desk) return
    for (const pane of desk.data.panes) {
      for (const viewId of pane.views) {
        const entry = this.views.get(viewId)
        if (!entry) continue
        const selected = viewId === pane.active
        entry.instance.container.hidden = !selected
        entry.instance.tab.classList.toggle('is-active', selected)
        entry.instance.tabButton.setAttribute('aria-selected', String(selected))
        entry.instance.tabButton.tabIndex = selected ? 0 : -1
      }
      const focused = this.activeDeskId === deskId && this.activePaneIdOf(deskId, desk.data) === pane.id
      desk.surface.setPaneActive(pane.id, focused)
    }
  }

  private refreshDeskVisibility(): void {
    const multiple = this.desks.size > 1
    for (const desk of this.desks.values()) {
      const empty = this.deskViewIds(desk.data).length === 0
      const hidden = empty && (!multiple || Boolean(desk.data.dock) || this.activeDeskId !== desk.id)
      desk.surface.element.hidden = hidden
      // 空 desk 只是暂时不可见：保留节点的矩形 / 停靠位置，但必须让 stage
      // wrapper 不可命中并隐藏 resize handles，否则会盖住下面画布节点。
      this.stage?.setSurfaceHidden(desk.id, hidden)
    }
  }

  private moveView(viewId: string, targetDeskId: string, targetPaneId?: string): void {
    const entry = this.views.get(viewId)
    if (!entry) return
    const source = this.desks.get(entry.deskId)
    const target = this.desks.get(targetDeskId)
    if (!source || !target) return
    const paneId = targetPaneId ?? this.activePaneIdOf(target.id, target.data)
    if (entry.deskId === targetDeskId && entry.paneId === paneId) return
    const sourcePaneSurface = source.surface.pane(entry.paneId)
    const targetPaneSurface = target.surface.pane(paneId)
    if (!sourcePaneSurface || !targetPaneSurface) return
    sourcePaneSurface.removeView(entry.instance.container)
    sourcePaneSurface.removeTab(entry.instance.tab)
    targetPaneSurface.addTab(entry.instance.tab)
    targetPaneSurface.addView(entry.instance.container)
    const originalPaneId = entry.paneId
    const nextSourcePanes = source.data.panes.map((candidate) => {
      if (candidate.id !== originalPaneId) return candidate
      const views = candidate.views.filter((view) => view !== viewId)
      return {
        ...candidate,
        views,
        active: candidate.active === viewId ? views[0] ?? null : candidate.active,
      }
    })
    const nextTargetPanes = target.data.panes.map((candidate) => {
      if (candidate.id !== paneId) return candidate
      return {
        ...candidate,
        views: candidate.views.includes(viewId) ? candidate.views : [...candidate.views, viewId],
        active: viewId,
      }
    })
    entry.deskId = targetDeskId
    entry.paneId = paneId
    if (source.id === target.id) {
      const panes = source.data.panes.map((candidate) => {
        if (candidate.id === originalPaneId) return nextSourcePanes.find((pane) => pane.id === candidate.id) ?? candidate
        if (candidate.id === paneId) return nextTargetPanes.find((pane) => pane.id === candidate.id) ?? candidate
        return candidate
      })
      this.updateDeskData(source.id, { ...source.data, panes })
      this.applyDeskActive(source.id)
    } else {
      this.updateDeskData(source.id, { ...source.data, panes: nextSourcePanes })
      this.updateDeskData(target.id, { ...target.data, panes: nextTargetPanes })
      this.applyDeskActive(source.id)
    }
    this.activeDeskId = target.id
    this.activePane.set(target.id, paneId)
    this.activateView(viewId)
    if (source.id !== target.id && this.deskViewIds(source.data).length === 0 && this.activeDeskId !== source.id) {
      this.removeDesk(source.id)
    }
  }

  private beginTabDrag(viewId: string, noteId: string, event: PointerEvent): void {
    if (event.button !== 0) return
    const target = event.target as HTMLElement | null
    if (target?.closest('.skein-editor-tab-close')) return
    event.stopPropagation()
    const entry = this.views.get(viewId)
    if (!entry) return
    const tab = entry.instance.tab
    const label = entry.instance.tabLabel.textContent ?? '笔记'
    let dragging = false
    let ghost: HTMLElement | null = null
    const cleanup = (): void => {
      ghost?.remove()
      ghost = null
      tab.classList.remove('is-dragging')
    }
    const finish = (state: PointerState | null, canceled: boolean): void => {
      const x = state?.clientX ?? 0
      const y = state?.clientY ?? 0
      const wasDragging = dragging
      cleanup()
      dragging = false
      if (!wasDragging || canceled) return
      this.suppressTabClick.add(viewId)
      window.setTimeout(() => this.suppressTabClick.delete(viewId), 0)
      const element = document.elementFromPoint(x, y)
      const paneElement = element?.closest<HTMLElement>('.skein-desk-pane')
      const deskElement = element?.closest<HTMLElement>('.skein-desk')
      const targetDeskId = deskElement?.dataset.deskId
      const targetPaneId = paneElement?.dataset.paneId
      if (targetDeskId && targetPaneId && this.desks.has(targetDeskId)) {
        if (targetDeskId !== entry.deskId || targetPaneId !== entry.paneId) {
          this.moveView(viewId, targetDeskId, targetPaneId)
        }
        return
      }
      if (targetDeskId === entry.deskId) return
      const host = this.ctx.screen.host()
      if (!host) return
      const hostRect = host.getBoundingClientRect()
      const { w, h } = this.viewport()
      const width = Math.min(620, Math.max(320, w - 80))
      const height = Math.min(720, Math.max(260, h - 100))
      const desk = this.createDesk({
        x: Math.max(8, Math.min(w - width - 8, Math.round(x - hostRect.left - 40))),
        y: Math.max(60, Math.min(h - height - 8, Math.round(y - hostRect.top - 22))),
        w: width,
        h: height,
      })
      this.activeDeskId = desk.id
      this.moveView(viewId, desk.id)
    }
    const started = this.ctx.pointer.begin(event, {
      onMove: (state) => {
        if (!dragging) {
          dragging = true
          tab.classList.add('is-dragging')
          ghost = document.createElement('div')
          ghost.className = 'skein-tab-ghost'
          ghost.textContent = label
          document.body.append(ghost)
        }
        state.event.preventDefault()
        if (ghost) {
          ghost.style.left = `${state.clientX + 10}px`
          ghost.style.top = `${state.clientY + 10}px`
        }
      },
      onEnd: (state) => finish(state, false),
      onCancel: (state) => finish(state, true),
    }, { threshold: 4, indicator: tab })
    if (!started) return
  }

  async close(noteId?: string): Promise<void> {
    if (noteId === undefined) {
      if (this.activeViewId) await this.closeView(this.activeViewId)
      return
    }
    const viewId = this.viewForNote(noteId)
    if (viewId) await this.closeView(viewId)
  }

  private async closeView(viewId: string): Promise<void> {
    const entry = this.views.get(viewId)
    if (!entry) return
    await entry.instance.flush()
    entry.instance.dispose()
    this.views.delete(viewId)
    const noteSet = this.noteViews.get(entry.noteId)
    noteSet?.delete(viewId)
    if (noteSet && noteSet.size === 0) this.noteViews.delete(entry.noteId)
    this.pool.release(entry.noteId)
    this.ctx.nodes.remove(viewId, EDITOR_OWNER)
    const source = this.desks.get(entry.deskId)
    if (source) {
      const panes = source.data.panes.map((pane) => {
        if (pane.id !== entry.paneId) return pane
        const views = pane.views.filter((candidate) => candidate !== viewId)
        return {
          ...pane,
          views,
          active: pane.active === viewId ? views[0] ?? null : pane.active,
        }
      })
      this.updateDeskData(source.id, { ...source.data, panes })
      this.applyDeskActive(source.id)
    }
    if (this.activeViewId === viewId) {
      this.activeViewId = null
      const updated = this.desks.get(entry.deskId)
      const sameDesk = updated
        ? this.deskViewIds(updated.data).find((candidate) => this.views.has(candidate))
        : undefined
      const next = sameDesk ?? this.findAnyView()
      if (next) this.activateView(next)
    }
    if (source && this.deskViewIds(source.data).length === 0 && this.activeDeskId !== source.id) {
      this.removeDesk(source.id)
    }
    this.refreshDeskVisibility()
  }

  private findAnyView(): string | null {
    for (const desk of this.desks.values()) {
      const view = this.deskViewIds(desk.data).find((candidate) => this.views.has(candidate))
      if (view) return view
    }
    return null
  }

  async closeAll(): Promise<void> {
    for (const viewId of [...this.views.keys()]) await this.closeView(viewId)
  }

  async createNote(): Promise<string> {
    const record = await this.ctx.noteNodes.create({ title: '未命名', source: '# 未命名\n\n' })
    this.workbench?.place(record.id)
    return record.id
  }

  dispose(): void {
    for (const entry of this.views.values()) entry.instance.dispose()
    this.pool.disposeAll()
    this.views.clear()
    this.noteViews.clear()
    this.pending.clear()
    for (const desk of this.desks.values()) desk.surface.dispose()
    this.desks.clear()
    this.activeViewId = null
    this.activeDeskId = null
  }
}

export const name = 'editor'
export const inject = ['nodes', 'noteNodes', 'commands', 'screen', 'settings', 'protocols', 'pointer']

const deskRolePreview = (role: string) => (node: NodeRecord, context: Parameters<NonNullable<import('@skein/plugin-protocols').NodeProtocolRole['render']>>[1]): void => {
  const data = readDeskData(node)
  if (!data) return
  const root = document.createElement('div')
  root.className = `skein-editor-role-preview skein-editor-role-${role}`
  const title = document.createElement('div')
  title.className = 'skein-editor-role-title'
  title.textContent = data.name || (role === 'dock' ? '停靠编辑器' : role === 'float' || role === 'overlay' ? '浮窗编辑器' : '编辑器')
  const meta = document.createElement('div')
  meta.className = 'skein-editor-role-meta'
  const views = data.panes.reduce((total, pane) => total + pane.views.length, 0)
  meta.textContent = `${data.panes.length} 个 pane · ${views} 个视图${data.dock ? ` · ${data.dock.edge}` : ''}`
  root.append(title, meta)
  context.element.replaceChildren(root)
}

const viewRolePreview = (ctx: Context) => (node: NodeRecord, context: Parameters<NonNullable<import('@skein/plugin-protocols').NodeProtocolRole['render']>>[1]): void => {
  const data = readViewData(node)
  if (!data) return
  const note = ctx.noteNodes.get(data.note)
  const path = note ? noteData(note)?.path : undefined
  const root = document.createElement('div')
  root.className = 'skein-editor-role-preview skein-editor-role-view'
  const title = document.createElement('div')
  title.className = 'skein-editor-role-title'
  title.textContent = path ? titleOfPath(path) : '笔记'
  const meta = document.createElement('div')
  meta.className = 'skein-editor-role-meta'
  meta.textContent = path ?? '未知笔记'
  root.append(title, meta)
  context.element.replaceChildren(root)
}

function registerEditorProtocol(ctx: Context, service: EditorServiceImpl): void {
  const measureDesk = (node: NodeRecord, role: string): { w: number; h: number } => {
    const data = readDeskData(node)
    if (!data) return { w: 480, h: 360 }
    if (role === 'dock' && data.dock) {
      if (data.dock.edge === 'bottom') return { w: data.rect.w, h: data.dock.size }
      return { w: data.dock.size, h: data.rect.h }
    }
    return { w: data.rect.w, h: data.rect.h }
  }
  const roles: Record<string, NodeProtocolRole> = {
    panel: {
      measure: (node: NodeRecord) => measureDesk(node, 'panel'),
      render: deskRolePreview('panel'),
      a11y: (node: NodeRecord) => ({ label: `编辑器面板：${readDeskData(node)?.name ?? ''}`, role: 'region' }),
    },
    desk: {
      measure: (node: NodeRecord) => measureDesk(node, 'desk'),
      render: deskRolePreview('desk'),
      a11y: (node: NodeRecord) => ({ label: `编辑器 desk：${readDeskData(node)?.name ?? ''}`, role: 'region' }),
    },
    float: {
      measure: (node: NodeRecord) => measureDesk(node, 'float'),
      render: deskRolePreview('float'),
      a11y: (node: NodeRecord) => ({ label: `浮窗编辑器：${readDeskData(node)?.name ?? ''}`, role: 'region' }),
    },
    overlay: {
      measure: (node: NodeRecord) => measureDesk(node, 'overlay'),
      render: deskRolePreview('overlay'),
      a11y: (node: NodeRecord) => ({ label: `浮窗编辑器：${readDeskData(node)?.name ?? ''}`, role: 'region' }),
    },
    dock: {
      measure: (node: NodeRecord) => measureDesk(node, 'dock'),
      render: deskRolePreview('dock'),
      a11y: (node: NodeRecord) => ({ label: `停靠编辑器：${readDeskData(node)?.name ?? ''}`, role: 'region' }),
    },
    view: {
      measure: () => ({ w: 480, h: 360 }),
      render: viewRolePreview(ctx),
      a11y: (node: NodeRecord) => ({ label: `编辑器视图：${readViewData(node)?.note ?? ''}`, role: 'region' }),
    },
    surface: {
      surface: {
        order: 20,
        placement: (node: NodeRecord) => {
          const data = readDeskData(node)
          if (!data) return { kind: 'fill' }
          if (data.dock) return { kind: 'dock', edge: data.dock.edge, size: data.dock.size }
          return { kind: 'box', x: data.rect.x, y: data.rect.y, w: data.rect.w, h: data.rect.h }
        },
        capabilities: {
          move: true,
          resize: true,
          dock: ['left', 'right', 'bottom'],
          close: false,
          copy: true,
          drop: false,
          minW: 280,
          minH: 220,
        },
        dragHandle: '.skein-desk-tabbar',
        applies: (node: NodeRecord) => readDeskData(node) !== null,
      },
      a11y: (node: NodeRecord) => ({ label: `编辑器 desk：${readDeskData(node)?.name ?? ''}`, role: 'region' }),
      mount: (node: NodeRecord, context) => {
        const surface = service.deskSurface(node.id)
        if (!surface) return null
        context.element.append(surface.element)
        surface.setHosted(true)
        return {
          focus: () => surface.focus(),
          place: (placement: SurfacePlacement) => service.applySurfacePlacement(node.id, placement),
          destroy: () => {
            surface.setHosted(false)
            surface.element.remove()
          },
        }
      },
    },
  }
  ctx.protocols.registerOwner({
    id: EDITOR_OWNER,
    resolve(node) {
      return node.owner === EDITOR_OWNER && (readDeskData(node) || readViewData(node)) ? 'editor' : null
    },
  })
  ctx.protocols.registerProtocol(EDITOR_OWNER, {
    id: 'editor',
    label: '编辑器',
    roles,
  })
}

export async function apply(ctx: Context): Promise<void> {
  const service = new EditorServiceImpl(ctx)
  await service.restore()
  ctx.effect(() => () => service.dispose())
  registerEditorProtocol(ctx, service)
  ctx.effect(() =>
    ctx.commands.register(
      { plugin: 'text', name: 'create' },
      async () => {
        const id = await service.createNote()
        await service.open(id)
      },
      { label: '新建笔记', icon: '+', placement: 'topbar', order: 10, description: '新建 Markdown 笔记' },
    ),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'text', name: 'open' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      const id = typeof record.id === 'string' ? record.id : ''
      if (!id) throw new Error('text.open 需要 { id }')
      await service.open(id)
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'text', name: 'close' }, async (args) => {
      const record = typeof args === 'object' && args !== null ? (args as Record<string, unknown>) : {}
      const id = typeof record.id === 'string' ? record.id : ''
      await service.close(id || undefined)
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'text', name: 'split' }, async () => {
      await service.split()
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'text', name: 'duplicate' }, async () => {
      await service.duplicate()
    }),
  )
  ctx.effect(() =>
    ctx.commands.register({ plugin: 'text', name: 'split-pane' }, async () => {
      await service.splitPane()
    }),
  )
  ctx.inject(['workbench'], (sub) => {
    const workbench = (sub as unknown as { workbench?: { place(nodeId: string): unknown } }).workbench
    service.setWorkbench(workbench)
    sub.effect(() => () => service.setWorkbench(undefined))
  })
  ctx.inject(['blocks'], (sub) => {
    const blocks = (sub as unknown as { blocks?: BlockProvider }).blocks
    service.setBlocks(blocks)
    sub.effect(() => () => service.setBlocks(undefined))
  })
  ctx.inject(['stage'], (sub) => {
    const stage = (sub as unknown as { stage?: StageVisibility }).stage
    service.setStage(stage)
    sub.effect(() => () => service.setStage(undefined))
  })
}

export default { name, inject, apply }

declare module 'cordis' {
  interface Context {
    editor: EditorService
  }
}
