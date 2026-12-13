import "katex/dist/katex.min.css";
import { redo, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { openSearchPanel } from "@codemirror/search";
import { EditorState, Prec, Transaction } from "@codemirror/state";
import {
	EditorView as CodeMirror,
	keymap,
	type ViewUpdate,
} from "@codemirror/view";
import {
	hydrateMarkdown,
	type NoteHost,
	type ParsedBlock,
	parseBlocks,
	renderMarkdown,
	snippet,
} from "@skein/plugin-text";
import type { EntityId, Hash, Screen, StorageEvent } from "@skein/protocol";
import { basicSetup } from "codemirror";
import type { Context } from "cordis";
import type { EditSession, SessionStatus } from "./session.js";

export type EditorMode = "edit" | "split" | "preview";

export interface EditorViewOptions {
	ctx: Context;
	text: NoteHost;
	screen: Screen;
	noteId: EntityId;
	/** editor 视图节点 id；分离 / 收回命令用它定位。 */
	editorId: string;
	session: EditSession;
	onClose(): void;
}

const STYLE_ID = "skein-editor-style";
const CSS = `
.skein-editor[hidden] { display: none; }
.skein-editor { position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0;
  overflow: hidden; background: var(--skein-bg); color: var(--skein-text);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-l);
  box-shadow: var(--skein-shadow-3); container-type: inline-size;
  font: var(--skein-ui-size)/1.5 var(--skein-font-ui); }
.skein-editor-head { display: flex; align-items: flex-start; gap: 12px; padding: 11px 14px 9px;
  background: var(--skein-bg); border-bottom: 1px solid var(--skein-border); }
.skein-editor-heading { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.skein-editor-title { margin: 0; font-size: 14px; line-height: 1.3; font-weight: 600;
  letter-spacing: -.005em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--skein-text); }
.skein-editor-sub { display: flex; align-items: center; gap: 8px; min-width: 0; }
.skein-editor-path { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; color: var(--skein-text-faint); background: none; border: 0;
  border-radius: var(--skein-radius-s); padding: 1px 3px 1px 0; text-align: left;
  font: 11px/1.3 var(--skein-font-mono); cursor: text; }
.skein-editor-path::before { content: '↳ '; opacity: .6; }
.skein-editor-path:hover { color: var(--skein-text-muted); background: var(--skein-bg-hover); }
.skein-editor-path-input { width: 100%; box-sizing: border-box; color: var(--skein-text);
  background: var(--skein-bg-input); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-s); padding: 3px 7px;
  font: 11px/1.3 var(--skein-font-mono); }
.skein-editor-path-input:focus { outline: none; border-color: var(--skein-accent); }
.skein-editor-status { display: inline-flex; align-items: center; gap: 5px; flex: none;
  color: var(--skein-text-faint); font-size: 11px; white-space: nowrap; }
.skein-editor-status::before { content: ''; width: 6px; height: 6px; border-radius: 50%;
  background: currentColor; opacity: .8; }
.skein-editor-status[data-dirty="true"] { color: var(--skein-warning); }
.skein-editor-status[data-error="true"] { color: var(--skein-danger); }
.skein-editor-actions { position: relative; display: flex; align-items: center; gap: 4px; flex: none;
  flex-wrap: wrap; justify-content: flex-end; }
.skein-editor-menu { position: absolute; top: calc(100% + 6px); right: 0; z-index: 30; min-width: 176px;
  padding: 4px; display: flex; flex-direction: column; gap: 1px;
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-m); box-shadow: var(--skein-shadow-2); }
.skein-editor-menu button { text-align: left; padding: 7px 10px; color: var(--skein-text-muted);
  background: transparent; border: 0; border-radius: var(--skein-radius-s);
  font: 12px/1.35 var(--skein-font-ui); cursor: pointer; white-space: nowrap; }
.skein-editor-menu button:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-editor-menu button.is-danger { color: var(--skein-danger); }
.skein-editor-menu button.is-danger:hover { background: var(--skein-danger-soft); }
.skein-editor-menu-sep { height: 1px; margin: 4px 6px; background: var(--skein-border); }
.skein-editor-modes { display: flex; padding: 2px; background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); }
.skein-editor-tab { color: var(--skein-text-muted); background: none; border: 0;
  border-radius: var(--skein-radius-s); padding: 4px 9px; font: 11.5px/1.2 var(--skein-font-ui);
  cursor: pointer; transition: color .12s ease, background .12s ease; }
.skein-editor-tab:hover { color: var(--skein-text); }
.skein-editor-tab.is-active { color: var(--skein-text); background: var(--skein-bg-elevated);
  box-shadow: var(--skein-shadow-1); }
.skein-editor-icon { display: inline-flex; align-items: center; justify-content: center; width: 27px;
  height: 27px; color: var(--skein-text-muted); background: none; border: 1px solid transparent;
  border-radius: var(--skein-radius-s); font: 12px/1 var(--skein-font-ui); cursor: pointer;
  transition: color .12s ease, background .12s ease, border-color .12s ease; }
.skein-editor-icon:hover { color: var(--skein-text); background: var(--skein-bg-hover); border-color: var(--skein-border); }
.skein-editor-icon:disabled { opacity: .35; cursor: default; }
.skein-editor-icon.is-open { color: var(--skein-text); background: var(--skein-bg-hover); border-color: var(--skein-border); }
.skein-editor-icon:disabled:hover { background: none; border-color: transparent; }
.skein-editor-save { color: var(--skein-text-muted); background: transparent;
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s); padding: 5px 11px;
  font: 11.5px/1.2 var(--skein-font-ui); cursor: pointer; transition: background .12s ease, color .12s ease; }
.skein-editor-save:hover:not(:disabled) { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-editor-save.is-dirty { color: #fff; background: var(--skein-accent-fill); border-color: var(--skein-accent-fill); }
.skein-editor-save.is-dirty:hover:not(:disabled) { background: var(--skein-accent-fill-hover); }
.skein-editor-save:disabled { opacity: .45; cursor: default; }
.skein-editor-body { position: relative; flex: 1; min-height: 0; display: flex; }
.skein-editor-pane { flex: 1; min-width: 0; min-height: 0; }
.skein-editor-cm { overflow: hidden; }
.skein-editor-cm[hidden], .skein-editor-preview[hidden] { display: none; }
.skein-editor-body[data-mode="split"] .skein-editor-cm { flex: 1 1 50%; border-right: 1px solid var(--skein-border); }
.skein-editor-body[data-mode="split"] .skein-editor-preview { flex: 1 1 50%; }
.skein-editor-cm .cm-editor { height: 100%; background: transparent; color: var(--skein-text); }
.skein-editor-cm .cm-scroller { overflow: auto; padding: 0 0 80px;
  font-family: var(--skein-font-text); font-size: var(--skein-text-size); line-height: 1.7; }
.skein-editor-cm .cm-content { max-width: 720px; margin: 0 auto; padding: 26px 34px 80px; caret-color: var(--skein-accent); }
.skein-editor-cm .cm-line { padding: 0 2px; }
.skein-editor-cm .cm-gutters { display: none; }
.skein-editor-cm .cm-activeLine { background: transparent; }
.skein-editor-cm .cm-selectionBackground, .skein-editor-cm ::selection {
  background: var(--skein-accent-soft) !important; }
.skein-editor-cm .cm-cursor, .skein-editor-cm .cm-dropCursor { borderLeftColor: var(--skein-accent); }
.skein-editor-cm .cm-foldPlaceholder { background: var(--skein-bg-elevated);
  border: 1px solid var(--skein-border); color: var(--skein-text-muted); }
.skein-editor-cm .cm-panels { background: var(--skein-bg-alt); color: var(--skein-text);
  border-color: var(--skein-border); }
.skein-editor-cm .cm-search { display: flex; flex-wrap: wrap; gap: 4px; padding: 6px 8px; }
.skein-editor-cm .cm-search input, .skein-editor-cm .cm-search button {
  color: var(--skein-text); background: var(--skein-bg-input); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-s); padding: 3px 7px; font: 11.5px/1.4 var(--skein-font-ui); }
.skein-editor-cm .cm-search button { cursor: pointer; }
.skein-editor-cm .cm-search label { color: var(--skein-text-muted); font-size: 11px; }
.skein-editor-preview { overflow: auto; padding: 30px 34px 90px; color: var(--skein-text);
  font-family: var(--skein-font-text); font-size: var(--skein-text-size); line-height: 1.7; }
.skein-editor-prose { max-width: 720px; margin: 0 auto; }
.skein-markdown { color: var(--skein-text); }
.cm-lp-block { margin: 2px 0 14px; white-space: normal; }
.cm-lp-block > :first-child { margin-top: 0; }
.cm-lp-block > :last-child { margin-bottom: 0; }
.cm-lp-block .skein-md-table-wrap { margin-bottom: 0; }
.cm-lp-block pre { margin: 0; }
.cm-lp-block .skein-md-image { margin: 0; }
.cm-lp-block.cm-lp-code { font-family: var(--skein-font-mono); }
.skein-markdown h1, .skein-markdown h2, .skein-markdown h3,
.skein-markdown h4, .skein-markdown h5, .skein-markdown h6 {
  margin: 1.5em 0 .6em; line-height: 1.3; color: var(--skein-text); font-weight: 650;
  letter-spacing: -.012em; }
.skein-markdown h1 { font-size: 1.8em; }
.skein-markdown h2 { font-size: 1.5em; }
.skein-markdown h3 { font-size: 1.25em; }
.skein-markdown h4 { font-size: 1.1em; }
.skein-markdown h5 { font-size: 1em; }
.skein-markdown h6 { font-size: .9em; color: var(--skein-text-muted); }
.skein-markdown p { margin: 0 0 .9em; }
.skein-markdown ul, .skein-markdown ol { margin: 0 0 .9em; padding-left: 1.6em; }
.skein-markdown li { margin: .18em 0; }
.skein-markdown a { color: var(--skein-accent); text-decoration: none; }
.skein-markdown a:hover { text-decoration: underline; }
.skein-markdown code { background: var(--skein-bg-secondary); border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-s); padding: .12em .35em;
  font: .86em/1.4 var(--skein-font-mono); color: var(--skein-text); }
.skein-markdown pre { margin: 0 0 1em; background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m);
  padding: 14px 16px; overflow: auto; line-height: 1.55; }
.skein-markdown pre code { border: 0; background: none; padding: 0; color: var(--skein-text); font-size: .86em; }
.skein-markdown blockquote { margin: 0 0 1em; padding: .2em 0 .2em 1em;
  border-left: 3px solid var(--skein-border-strong); background: transparent;
  border-radius: 0 var(--skein-radius-m) var(--skein-radius-m) 0; color: var(--skein-text-muted); }
.skein-markdown blockquote p { margin: .2em 0; }
.skein-markdown hr { margin: 1.6em 0; border: 0; border-top: 1px solid var(--skein-border); }
.skein-markdown table { border-collapse: collapse; width: 100%; margin: 0 0 1em; font-size: .92em; }
.skein-markdown th, .skein-markdown td { border: 1px solid var(--skein-border);
  padding: 6px 10px; text-align: left; vertical-align: top; }
.skein-markdown th { background: var(--skein-bg-secondary); color: var(--skein-text); font-weight: 600; }
.skein-markdown tr:hover td { background: var(--skein-bg-hover); }
.skein-md-table-wrap { width: 100%; overflow-x: auto; margin: 0 0 1em; }
.skein-md-table-wrap table { margin: 0; }
.skein-md-task { accent-color: var(--skein-accent); margin: 0 7px 0 0; vertical-align: -1px; }
.skein-markdown li:has(.skein-md-task),
.skein-markdown li.skein-md-task-line,
.skein-markdown .skein-md-task-line { list-style: none; }
.skein-markdown li.skein-md-task-line:has(input:checked),
.skein-markdown li:has(.skein-md-task input:checked) {
  color: var(--skein-text-faint); text-decoration: line-through; }
.skein-markdown ul:has(.skein-md-task) { padding-left: 18px; }
.skein-md-footnote-def { display: flex; gap: 8px; align-items: flex-start; margin: 0 0 8px;
  padding: 8px 10px; border-left: 2px solid var(--skein-border); color: var(--skein-text-muted);
  font-size: .92em; line-height: 1.6; }
.skein-md-footnote-label { flex: none; color: var(--skein-accent); font-weight: 600; font-size: .9em; }
.skein-md-footnote-body { min-width: 0; }
.skein-md-footnote-body > :first-child { margin-top: 0; }
.skein-md-footnote-body > :last-child { margin-bottom: 0; }
.skein-markdown .skein-md-callout { border: 1px solid var(--skein-accent-line);
  border-left: 4px solid var(--skein-accent); background: var(--skein-accent-soft);
  padding: 10px 14px; border-radius: var(--skein-radius-m); }
.skein-md-callout-head { display: flex; align-items: center; gap: 7px; margin: 0 0 6px;
  color: var(--skein-accent); font-size: 13px; font-weight: 650; letter-spacing: .01em;
  cursor: pointer; user-select: none; }
.skein-md-callout-head::before { content: 'i'; flex: none; display: inline-flex; align-items: center;
  justify-content: center; width: 15px; height: 15px; border: 1px solid currentColor; border-radius: 50%;
  font: 600 10px/1 var(--skein-font-ui); opacity: .8; }
.skein-md-callout[data-callout="warning"] .skein-md-callout-head::before { content: '!'; }
.skein-md-callout[data-callout="danger"] .skein-md-callout-head::before,
.skein-md-callout[data-callout="error"] .skein-md-callout-head::before { content: '×'; }
.skein-md-callout[data-callout="tip"] .skein-md-callout-head::before,
.skein-md-callout[data-callout="success"] .skein-md-callout-head::before { content: '✓'; }
.skein-md-callout[data-callout="quote"] .skein-md-callout-head::before { content: '”'; }
.skein-md-callout-head:focus-visible { outline: 2px solid var(--skein-accent); outline-offset: 2px; border-radius: var(--skein-radius-s); }
.skein-md-callout-title { flex: 1; min-width: 0; }
.skein-md-callout-chevron { flex: none; transition: transform .12s ease; opacity: .7; }
.skein-md-callout[data-folded="true"] .skein-md-callout-chevron { transform: rotate(-90deg); }
.skein-md-callout[data-folded="true"] .skein-md-callout-body { display: none; }
.skein-md-callout-body > :first-child { margin-top: 0; }
.skein-md-callout-body > :last-child { margin-bottom: 0; }
.skein-md-callout[data-callout="warning"] { border-color: var(--skein-warning);
  background: var(--skein-warning-soft); }
.skein-md-callout[data-callout="warning"] .skein-md-callout-head { color: var(--skein-warning); }
.skein-md-callout[data-callout="danger"], .skein-md-callout[data-callout="error"] {
  border-color: var(--skein-danger); background: var(--skein-danger-soft); }
.skein-md-callout[data-callout="danger"] .skein-md-callout-head,
.skein-md-callout[data-callout="error"] .skein-md-callout-head { color: var(--skein-danger); }
.skein-md-callout[data-callout="tip"], .skein-md-callout[data-callout="success"] {
  border-color: var(--skein-success); background: var(--skein-success-soft); }
.skein-md-callout[data-callout="tip"] .skein-md-callout-head,
.skein-md-callout[data-callout="success"] .skein-md-callout-head { color: var(--skein-success); }
.skein-md-embed-block { margin: 6px 0 12px; padding: 2px 0 2px 12px; border-left: 2px solid var(--skein-border-strong); }
.skein-md-embed-block > :last-child { margin-bottom: 0; }
.skein-md-embed-block.is-missing { border-left-color: var(--skein-danger); color: var(--skein-danger); font-size: 12px; }
.skein-md-math-error { color: var(--skein-danger); }
.skein-md-math:not([data-rendered]) { font-family: var(--skein-font-mono); color: var(--skein-text-muted); }
.skein-md-image { display: block; max-width: 100%; height: auto; margin: 8px 0 14px;
  border-radius: var(--skein-radius-m); border: 1px solid var(--skein-border); cursor: zoom-in; }
.skein-md-image-missing { min-height: 36px; border-style: dashed; border-color: var(--skein-danger); }
.skein-md-embed { display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px;
  border-radius: var(--skein-radius-s); background: var(--skein-accent-soft); color: var(--skein-accent);
  border: 1px dashed var(--skein-accent-line); font-size: 12px; }
.skein-md-embed-note { border-left: 2px solid var(--skein-accent-line); padding: 2px 0 2px 12px; margin: 6px 0 12px; }
.skein-md-embed-title { color: var(--skein-text-faint); font-size: 11px; margin-bottom: 4px; }
.skein-md-wikilink { color: var(--skein-accent); border-bottom: 1px dashed var(--skein-accent-line); cursor: pointer; }
.skein-md-math-block { overflow-x: auto; margin: 0 0 1em; }
.skein-md-mermaid { margin: 0 0 1em; border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-m); padding: 12px; background: var(--skein-bg-alt); }
.skein-md-mermaid::before { content: 'mermaid'; display: block; color: var(--skein-text-faint);
  font-size: 10px; text-transform: uppercase; letter-spacing: .06em; margin-bottom: 6px; }
.skein-editor-blocks { position: absolute; left: 0; right: 0; bottom: 0; z-index: 6;
  max-height: 42%; min-height: 0; display: none; flex-direction: column;
  border-top: 1px solid var(--skein-border); background: var(--skein-bg-alt);
  box-shadow: var(--skein-shadow-2); }
.skein-editor-blocks[open] { display: flex; }
.skein-editor-blocks[hidden] { display: none; }
.skein-editor-blocks-head { display: flex; align-items: center; gap: 8px; padding: 8px 14px;
  color: var(--skein-text-muted); font-size: 10.5px; letter-spacing: .06em; text-transform: uppercase;
  cursor: pointer; list-style: none; user-select: none; }
.skein-editor-blocks-head::-webkit-details-marker { display: none; }
.skein-editor-blocks-title { font-weight: 600; }
.skein-editor-blocks-count { display: inline-flex; align-items: center; justify-content: center;
  min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px;
  background: var(--skein-bg-secondary); color: var(--skein-text-muted); font-size: 10px; letter-spacing: 0; }
.skein-editor-blocks-hint { margin-left: auto; color: var(--skein-text-faint); font-size: 10.5px;
  text-transform: none; letter-spacing: 0; }
.skein-editor-blocks-list { flex: 1; min-height: 0; overflow: auto; padding: 0 12px 10px;
  display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 6px; align-content: start; }
.skein-editor-block { position: relative; display: flex; flex-direction: column; gap: 3px;
  padding: 8px 9px; border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m);
  background: var(--skein-bg-secondary); cursor: grab; }
.skein-editor-block:hover { border-color: var(--skein-border-strong); background: var(--skein-bg-elevated); }
.skein-editor-block-meta { color: var(--skein-text-faint); font: 10px/1.4 var(--skein-font-mono); }
.skein-editor-block-text { color: var(--skein-text-muted); font-size: 12px; line-height: 1.45;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.skein-editor-block button { align-self: flex-start; margin-top: 2px; opacity: .6; color: var(--skein-accent);
  background: transparent; border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s);
  font-size: 10.5px; padding: 2px 7px; cursor: pointer; }
.skein-editor-block:hover button { opacity: 1; }
.skein-editor-empty { grid-column: 1 / -1; color: var(--skein-text-faint); padding: 4px 4px 8px; font-size: 11.5px; }
.skein-block-ghost { position: fixed; z-index: 2000; max-width: 260px; pointer-events: none;
  padding: 8px 10px; border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-m);
  background: var(--skein-bg-secondary); color: var(--skein-text); font: 12px/1.4 var(--skein-font-ui);
  box-shadow: var(--skein-shadow-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.skein-lightbox { background: rgba(0,0,0,.82); }
.skein-lightbox img { max-width: min(92vw, 1400px); max-height: 88vh; border-radius: var(--skein-radius-m);
  box-shadow: var(--skein-shadow-3); }
.skein-history { display: flex; flex-direction: column; width: min(720px, 92vw); max-height: 78vh;
  overflow: hidden; background: var(--skein-bg-secondary); color: var(--skein-text);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-l);
  box-shadow: var(--skein-shadow-3); }
.skein-history-head { display: flex; align-items: center; justify-content: space-between;
  padding: 13px 16px; border-bottom: 1px solid var(--skein-border); font-size: 14px; font-weight: 600; }
.skein-history-body { display: flex; min-height: 0; flex: 1; }
.skein-history-list { width: 230px; overflow: auto; border-right: 1px solid var(--skein-border); padding: 6px; }
.skein-history-item { display: flex; flex-direction: column; gap: 2px; width: 100%; text-align: left;
  padding: 8px 9px; color: var(--skein-text); background: none; border: 0;
  border-radius: var(--skein-radius-s); cursor: pointer; }
.skein-history-item:hover, .skein-history-item.is-active { background: var(--skein-bg-hover); }
.skein-history-item span { color: var(--skein-text-faint); font-size: 10.5px; }
.skein-history-preview { flex: 1; overflow: auto; padding: 14px 16px; color: var(--skein-text-muted);
  font: 11.5px/1.65 var(--skein-font-mono); white-space: pre-wrap; }
.skein-history-actions { display: flex; gap: 8px; padding: 10px 14px; border-top: 1px solid var(--skein-border); }
@media (max-width: 760px) {
  .skein-editor-cm .cm-content { padding: 20px 20px 70px; }
  .skein-editor-preview { padding: 22px 20px 80px; }
}
@container (max-width: 540px) {
  .skein-editor-head { flex-wrap: wrap; row-gap: 8px; padding: 10px 12px 9px; }
  .skein-editor-heading { flex-basis: 100%; }
  .skein-editor-sub { gap: 6px; }
  .skein-editor-actions { width: 100%; justify-content: flex-start; flex-wrap: wrap; }
  .skein-editor-title { font-size: 13.5px; }
  .skein-editor-cm .cm-content { padding: 20px 20px 72px; }
  .skein-editor-preview { padding: 22px 20px 82px; }
}
`;

let styleInjected = false;

function injectStyle(): void {
	if (styleInjected || typeof document === "undefined") return;
	styleInjected = true;
	const style = document.createElement("style");
	style.id = STYLE_ID;
	style.textContent = CSS;
	document.head.appendChild(style);
}

function normalizeNotePath(input: string, current: string): string | null {
	let path = input.trim().replace(/\\/g, "/").replace(/^\/+/, "");
	if (!path) return null;
	if (!path.toLowerCase().endsWith(".md")) path += ".md";
	if (!path.includes("/")) {
		const slash = current.lastIndexOf("/");
		path = (slash >= 0 ? current.slice(0, slash + 1) : "") + path;
	}
	const parts = path.split("/");
	if (parts.some((part) => part === "" || part === "." || part === ".."))
		return null;
	return path;
}

const formatTime = (at: number): string =>
	new Date(at).toLocaleString(undefined, {
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
	});

/**
 * 一个 editor 视图：只负责一篇笔记的写作表面。
 * 它不再有 backdrop / 全局 Esc / close 生命周期；这些归 desk 和 screen 层。
 */
export class EditorView {
	readonly element: HTMLElement;
	private readonly titleEl: HTMLElement;
	private readonly pathEl: HTMLButtonElement;
	private readonly statusEl: HTMLElement;
	private readonly saveBtn: HTMLButtonElement;
	private readonly modeButtons = new Map<EditorMode, HTMLButtonElement>();
	private moreButton: HTMLButtonElement | null = null;
	private moreMenu: HTMLElement | null = null;
	private offMenuDoc: (() => void) | null = null;
	private readonly body: HTMLElement;
	private readonly cmHost: HTMLElement;
	private readonly previewHost: HTMLElement;
	private readonly blocksEl: HTMLDetailsElement;
	private readonly blocksHost: HTMLElement;
	private readonly blocksCountEl: HTMLElement;
	private view: CodeMirror | null = null;
	private renameInput: HTMLInputElement | null = null;
	private mode: EditorMode = "edit";
	private timer: ReturnType<typeof setTimeout> | null = null;
	private blocksTimer: ReturnType<typeof setTimeout> | null = null;
	private pendingMode: EditorMode | null = null;
	private readonly unwatch: () => void;
	private readonly unsubscribe: () => void;
	private disposed = false;

	constructor(private readonly options: EditorViewOptions) {
		injectStyle();
		const { ctx, text, noteId } = options;
		const note = text.note(noteId);
		this.element = document.createElement("div");
		this.element.className = "skein-editor";
		this.element.dataset.noteId = noteId;
		this.element.dataset.editor = "";

		const head = document.createElement("header");
		head.className = "skein-editor-head";
		const heading = document.createElement("div");
		heading.className = "skein-editor-heading";
		const title = document.createElement("h2");
		title.className = "skein-editor-title";
		title.textContent = note?.title || "笔记";
		const sub = document.createElement("div");
		sub.className = "skein-editor-sub";
		const path = document.createElement("button");
		path.type = "button";
		path.className = "skein-editor-path";
		path.title = "点击重命名文件";
		path.textContent = note?.path ?? "";
		path.addEventListener("click", () => this.beginRename());
		const status = document.createElement("span");
		status.className = "skein-editor-status";
		status.textContent = "已打开";
		sub.append(path, status);
		heading.append(title, sub);
		head.append(heading);

		const actions = document.createElement("div");
		actions.className = "skein-editor-actions";
		const modes = document.createElement("div");
		modes.className = "skein-editor-modes";
		modes.setAttribute("role", "tablist");
		for (const [mode, label] of [
			["edit", "编辑"],
			["split", "分栏"],
			["preview", "预览"],
		] as const) {
			const button = document.createElement("button");
			button.type = "button";
			button.className = "skein-editor-tab";
			button.textContent = label;
			button.dataset.mode = mode;
			button.setAttribute("role", "tab");
			button.addEventListener("click", () => this.setMode(mode));
			modes.append(button);
			this.modeButtons.set(mode, button);
		}
		const undoBtn = this.iconButton("↶", "撤销（Mod-Z）", () => {
			if (this.view) undo(this.view);
		});
		const redoBtn = this.iconButton("↷", "重做（Mod-Shift-Z）", () => {
			if (this.view) redo(this.view);
		});
		const findBtn = this.iconButton("⌕", "查找替换（Mod-F）", () => {
			if (this.view) {
				this.view.focus();
				openSearchPanel(this.view);
			}
		});
		const historyBtn = this.iconButton("◷", "文件历史", () => {
			void this.openHistory();
		});
		const save = document.createElement("button");
		save.type = "button";
		save.className = "skein-editor-save";
		save.textContent = "保存";
		save.addEventListener("click", () => {
			void this.save(true);
		});
		const more = this.iconButton("⋯", "视图操作", () => this.toggleMoreMenu());
		const close = this.iconButton("✕", "关闭编辑器", () => options.onClose());
		this.moreButton = more;
		actions.append(
			modes,
			undoBtn,
			redoBtn,
			findBtn,
			historyBtn,
			save,
			more,
			close,
		);
		head.append(actions);

		const body = document.createElement("div");
		body.className = "skein-editor-body";
		const cmHost = document.createElement("div");
		cmHost.className = "skein-editor-pane skein-editor-cm";
		const previewHost = document.createElement("div");
		previewHost.className = "skein-editor-pane skein-editor-preview";
		previewHost.hidden = true;
		body.append(cmHost, previewHost);

		const blocks = document.createElement("details");
		blocks.className = "skein-editor-blocks";
		blocks.open = false;
		const blocksHead = document.createElement("summary");
		blocksHead.className = "skein-editor-blocks-head";
		const blocksTitle = document.createElement("span");
		blocksTitle.className = "skein-editor-blocks-title";
		blocksTitle.textContent = "Blocks";
		const blocksCount = document.createElement("span");
		blocksCount.className = "skein-editor-blocks-count";
		blocksCount.textContent = "0";
		const hint = document.createElement("span");
		hint.className = "skein-editor-blocks-hint";
		hint.textContent = "拖到画布，或点“放置”";
		blocksHead.append(blocksTitle, blocksCount, hint);
		const list = document.createElement("div");
		list.className = "skein-editor-blocks-list";
		blocks.append(blocksHead, list);

		this.element.append(head, body, blocks);
		this.titleEl = title;
		this.pathEl = path;
		this.statusEl = status;
		this.saveBtn = save;
		this.body = body;
		this.cmHost = cmHost;
		this.previewHost = previewHost;
		this.blocksEl = blocks;
		this.blocksHost = list;
		this.blocksCountEl = blocksCount;

		// 路径 / 删除提示仍由视图处理；内容同步与保存归 session。
		this.unwatch = ctx.on("storage/change", (event) => {
			if (event.type === "rename" && event.from === text.note(noteId)?.path) {
				this.pathEl.textContent = event.to;
			}
		});
		this.unsubscribe = options.session.subscribe((event) => {
			if (event.type === "status") {
				this.applyStatus(event.status);
			} else if (event.type === "saved") {
				this.refreshHeader();
			} else if (event.type === "change") {
				this.afterChange();
			}
		});
	}

	get cm(): CodeMirror | null {
		return this.view;
	}

	get title(): string {
		return this.titleEl.textContent ?? "";
	}

	adopt(state: EditorState): void {
		if (!this.view || this.view.state === state) return;
		this.view.setState(state);
		this.afterChange();
	}

	status(next: SessionStatus): void {
		this.applyStatus(next);
	}

	saved(): void {
		this.refreshHeader();
	}

	private applyStatus(next: SessionStatus): void {
		this.setStatus(next.text, next.dirty, next.error);
	}

	private refreshHeader(): void {
		const note = this.options.text.note(this.options.noteId);
		if (!note) return;
		this.titleEl.textContent = note.title || this.titleEl.textContent;
		this.titleEl.title = note.title;
		this.pathEl.textContent = note.path;
		this.saveBtn.disabled = this.options.session.deleted;
	}

	private afterChange(): void {
		const source = this.view?.state.doc.toString();
		if (source === undefined) return;
		if (this.mode !== "edit") this.schedulePreview(source);
		if (this.blocksTimer !== null) clearTimeout(this.blocksTimer);
		this.blocksTimer = setTimeout(() => {
			this.blocksTimer = null;
			this.renderBlocks(source);
		}, 120);
	}

	private closeMoreMenu(): void {
		this.moreMenu?.remove();
		this.moreMenu = null;
		this.offMenuDoc?.();
		this.offMenuDoc = null;
		this.moreButton?.classList.remove("is-open");
	}

	private toggleMoreMenu(): void {
		if (this.moreMenu) {
			this.closeMoreMenu();
			return;
		}
		const actions = this.moreButton?.parentElement;
		if (!actions) return;
		const menu = document.createElement("div");
		menu.className = "skein-editor-menu";
		menu.setAttribute("role", "menu");
		const run = (ref: { plugin: string; name: string; args?: unknown }): void => {
			this.closeMoreMenu();
			void this.options.ctx.commands.run(ref);
		};
		const add = (label: string, action: () => void): void => {
			const button = document.createElement("button");
			button.type = "button";
			button.setAttribute("role", "menuitem");
			button.textContent = label;
			button.addEventListener("click", action);
			menu.append(button);
		};
		const id = this.options.editorId;
		add("分离 / 收回浮窗", () => run({ plugin: "text", name: "detach", args: { id } }));
		add("停靠到右侧", () => run({ plugin: "text", name: "dock", args: { id, edge: "right" } }));
		add("停靠到底部", () => run({ plugin: "text", name: "dock", args: { id, edge: "bottom" } }));
		const blocksItem = document.createElement("button");
		blocksItem.type = "button";
		blocksItem.setAttribute("role", "menuitem");
		blocksItem.textContent = "Blocks 抽屉";
		blocksItem.addEventListener("click", () => {
			this.closeMoreMenu();
			this.blocksEl.open = !this.blocksEl.open;
		});
		menu.append(blocksItem);
		const sep = document.createElement("div");
		sep.className = "skein-editor-menu-sep";
		menu.append(sep);
		add("拆分当前面板", () => run({ plugin: "text", name: "split-pane" }));
		add("复制视图", () => run({ plugin: "text", name: "duplicate", args: { id } }));
		add("新建分栏", () => run({ plugin: "text", name: "split" }));
		const deleteSep = document.createElement("div");
		deleteSep.className = "skein-editor-menu-sep";
		menu.append(deleteSep);
		const deleteNote = document.createElement("button");
		deleteNote.type = "button";
		deleteNote.className = "is-danger";
		deleteNote.setAttribute("role", "menuitem");
		deleteNote.textContent = "删除笔记";
		deleteNote.addEventListener("click", () =>
			run({
				plugin: "text",
				name: "delete",
				args: { id: this.options.noteId },
			}),
		);
		menu.append(deleteNote);
		actions.append(menu);
		this.moreMenu = menu;
		this.moreButton?.classList.add("is-open");
		const onDoc = (event: PointerEvent): void => {
			const target = event.target as Node | null;
			if (!target) return;
			if (menu.contains(target) || this.moreButton?.contains(target)) return;
			this.closeMoreMenu();
		};
		const onKey = (event: KeyboardEvent): void => {
			if (event.key === "Escape") this.closeMoreMenu();
		};
		document.addEventListener("pointerdown", onDoc, true);
		document.addEventListener("keydown", onKey, true);
		this.offMenuDoc = () => {
			document.removeEventListener("pointerdown", onDoc, true);
			document.removeEventListener("keydown", onKey, true);
		};
	}

	private iconButton(
		glyph: string,
		label: string,
		action: () => void,
	): HTMLButtonElement {
		const button = document.createElement("button");
		button.type = "button";
		button.className = "skein-editor-icon";
		button.title = label;
		button.setAttribute("aria-label", label);
		button.textContent = glyph;
		button.addEventListener("click", action);
		return button;
	}

	async load(): Promise<void> {
		const { ctx, text, noteId } = this.options;
		const note = text.note(noteId);
		if (!note) throw new Error(`未知笔记：${noteId}`);
		this.createEditor();
		this.renderBlocks(this.view?.state.doc.toString() ?? "");
		const defaultMode = await ctx.settings.get<EditorMode>("editor.mode");
		const previewDefault =
			(await ctx.settings.get<boolean>("editor.preview")) === true;
		this.setMode(
			this.pendingMode ?? defaultMode ?? (previewDefault ? "preview" : "edit"),
		);
		await this.maybeRestoreDraft();
	}

	private createEditor(): void {
		const state = this.options.session.state;
		if (!state) throw new Error("编辑会话还没准备好");
		this.view = new CodeMirror({ state, parent: this.cmHost });
		this.options.session.attach(this);
		this.options.session.bindMode(this.view, () => this.cycleMode());
		this.applyStatus({
			text: this.options.session.deleted ? "文件缺失" : "已打开",
			dirty: this.options.session.dirty,
			error: this.options.session.deleted,
		});
	}

	private schedulePreview(source: string): void {
		if (this.timer !== null) clearTimeout(this.timer);
		this.timer = setTimeout(() => {
			this.timer = null;
			void this.renderPreview(source);
		}, 180);
	}

	private setStatus(text: string, dirty = false, error = false): void {
		this.statusEl.textContent = text;
		this.statusEl.dataset.dirty = dirty ? "true" : "false";
		this.statusEl.dataset.error = error ? "true" : "false";
		this.saveBtn.classList.toggle("is-dirty", dirty);
	}

	setMode(mode: EditorMode): void {
		this.mode = mode;
		this.pendingMode = mode;
		this.body.dataset.mode = mode;
		this.cmHost.hidden = mode === "preview";
		this.previewHost.hidden = mode === "edit";
		for (const [key, button] of this.modeButtons) {
			button.classList.toggle("is-active", key === mode);
			button.setAttribute("aria-selected", String(key === mode));
		}
		if (mode !== "edit" && this.view) {
			void this.renderPreview(this.view.state.doc.toString());
		}
		if (mode === "preview") this.previewHost.focus();
		else this.view?.requestMeasure();
	}

	private cycleMode(): void {
		const next: Record<EditorMode, EditorMode> = {
			edit: "split",
			split: "preview",
			preview: "edit",
		};
		this.setMode(next[this.mode]);
	}

	focus(): void {
		if (this.mode === "preview") this.previewHost.focus();
		else this.view?.focus();
	}

	private async renderPreview(source: string): Promise<void> {
		const prose = document.createElement("div");
		prose.className = "skein-editor-prose skein-markdown";
		prose.innerHTML = renderMarkdown(source);
		this.previewHost.replaceChildren(prose);
		await hydrateMarkdown(prose, {
			assetUrl: (src) => this.options.text.assets.url(src),
			openImage: (src) => this.openImage(src),
			toggleTask: (line, checked) => this.toggleTask(line, checked),
			openWikilink: (target) => this.openWikilink(target),
			embed: (target, depth) =>
				Promise.resolve(this.options.text.embedHtml(target, depth)),
			onLine: (line) => this.gotoLine(line),
			calloutFolded: (key) =>
				this.options.text.calloutFolded(this.options.noteId, key),
			toggleCallout: (key, folded) => {
				void this.options.text.setCalloutFolded(
					this.options.noteId,
					key,
					folded,
				);
			},
		});
	}

	private async openImage(src: string): Promise<void> {
		const overlay = this.options.screen.overlay({
			label: "图片",
			className: "skein-lightbox",
			closeOnBackdrop: true,
		});
		const img = document.createElement("img");
		img.alt = src;
		const url = await this.options.text.assets.url(src);
		if (url) img.src = url;
		overlay.element.append(img);
	}

	private openWikilink(target: string): void {
		const id = this.options.text.resolveLink(target);
		if (!id) {
			this.options.screen.toast(`找不到笔记：${target}`);
			return;
		}
		void this.options.ctx.commands.run({
			plugin: "text",
			name: "open",
			args: { id },
		});
	}

	private gotoLine(line: number): void {
		if (!this.view) return;
		const doc = this.view.state.doc;
		const clamped = Math.max(1, Math.min(doc.lines, line + 1));
		const pos = doc.line(clamped).from;
		this.view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
		this.view.focus();
	}

	private toggleTask(lineNumber: number, checked: boolean): void {
		this.options.session.toggleTask(lineNumber, checked);
	}

	private async save(forceSnapshot: boolean): Promise<boolean> {
		return this.options.session.save(forceSnapshot);
	}

	async flush(): Promise<boolean> {
		return this.options.session.flush();
	}

	private async maybeRestoreDraft(): Promise<void> {
		const draft = this.options.session.claimDraft();
		if (!draft) return;
		const current = this.view?.state.doc.toString() ?? "";
		if (draft.source === current) {
			await this.options.text.drafts.clear(this.options.noteId);
			return;
		}
		const overlay = this.options.screen.overlay({
			label: "恢复草稿",
			className: "skein-history-overlay",
		});
		const panel = document.createElement("div");
		panel.className = "skein-history";
		const head = document.createElement("div");
		head.className = "skein-history-head";
		head.textContent = `发现 ${formatTime(draft.at)} 的草稿`;
		const body = document.createElement("div");
		body.className = "skein-history-preview";
		body.textContent = draft.source.slice(0, 4000);
		const actions = document.createElement("div");
		actions.className = "skein-history-actions";
		const restore = document.createElement("button");
		restore.type = "button";
		restore.className = "skein-editor-save";
		restore.textContent = "恢复草稿";
		restore.addEventListener("click", () => {
			this.options.session.replaceAll(draft.source);
			void this.options.text.drafts.clear(this.options.noteId);
			overlay.close();
			this.options.screen.toast("已恢复草稿；保存后写入文件");
		});
		const discard = document.createElement("button");
		discard.type = "button";
		discard.className = "skein-editor-tab";
		discard.textContent = "丢弃";
		discard.addEventListener("click", () => {
			void this.options.text.drafts.clear(this.options.noteId);
			overlay.close();
		});
		actions.append(restore, discard);
		panel.append(head, body, actions);
		overlay.element.append(panel);
	}

	private renderBlocks(source: string): void {
		const blocks = parseBlocks(source);
		this.blocksCountEl.textContent = String(blocks.length);
		this.blocksEl.hidden = blocks.length === 0;
		this.blocksHost.replaceChildren();
		if (blocks.length === 0) {
			const empty = document.createElement("div");
			empty.className = "skein-editor-empty";
			empty.textContent = "还没有可放置的 block。";
			this.blocksHost.append(empty);
			return;
		}
		for (const block of blocks) this.blocksHost.append(this.blockItem(block));
	}

	private blockItem(block: ParsedBlock): HTMLElement {
		const item = document.createElement("div");
		item.className = "skein-editor-block";
		item.dataset.index = String(block.locator.index);
		const meta = document.createElement("div");
		meta.className = "skein-editor-block-meta";
		meta.textContent = `${block.locator.heading || "文档开头"} · #${block.locator.index + 1}`;
		const text = document.createElement("div");
		text.className = "skein-editor-block-text";
		text.textContent = snippet(block.text, 110);
		const place = document.createElement("button");
		place.type = "button";
		place.textContent = "放置";
		place.title = "放到画布";
		place.addEventListener("click", (event) => {
			event.stopPropagation();
			void this.placeBlock(block);
		});
		item.append(meta, text, place);
		item.addEventListener("pointerdown", (event) => {
			if ((event.target as HTMLElement).closest("button")) return;
			this.startBlockDrag(event, block);
		});
		return item;
	}

	private async placeBlock(
		block: ParsedBlock,
		point?: { x: number; y: number },
	): Promise<void> {
		if (this.options.session.dirty && !(await this.save(true))) return;
		try {
			await this.options.ctx.commands.run({
				plugin: "text",
				name: "block.place",
				args: {
					id: this.options.noteId,
					locator: block.locator,
					...(point ?? {}),
				},
			});
			this.setStatus("块已放到画布");
		} catch (error) {
			this.setStatus(
				error instanceof Error ? error.message : "放置失败",
				false,
				true,
			);
		}
	}

	private startBlockDrag(event: PointerEvent, block: ParsedBlock): void {
		if (event.button !== 0) return;
		event.preventDefault();
		const ghost = document.createElement("div");
		ghost.className = "skein-block-ghost";
		ghost.textContent = snippet(block.text, 90);
		(this.options.screen.host() ?? document.body).append(ghost);
		const move = (moveEvent: PointerEvent) => {
			ghost.style.left = `${moveEvent.clientX + 14}px`;
			ghost.style.top = `${moveEvent.clientY + 14}px`;
		};
		const cleanup = () => {
			ghost.remove();
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", cancel);
		};
		const cancel = () => cleanup();
		const up = (upEvent: PointerEvent) => {
			cleanup();
			const viewport = document.querySelector<HTMLElement>(".skein-viewport");
			if (!viewport) return;
			const rect = viewport.getBoundingClientRect();
			if (
				upEvent.clientX < rect.left ||
				upEvent.clientX > rect.right ||
				upEvent.clientY < rect.top ||
				upEvent.clientY > rect.bottom
			) {
				return;
			}
			const root = this.options.ctx.workspace.doc().root;
			const world = this.options.ctx.ui.toWorld(root, {
				x: upEvent.clientX - rect.left,
				y: upEvent.clientY - rect.top,
			});
			void this.placeBlock(block, {
				x: Math.round(world.x - 60),
				y: Math.round(world.y - 30),
			});
		};
		move(event);
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", cancel);
	}

	private beginRename(): void {
		const path = this.options.text.note(this.options.noteId)?.path;
		if (!path || this.renameInput) return;
		const input = document.createElement("input");
		input.className = "skein-editor-path-input";
		input.type = "text";
		input.value = path;
		input.spellcheck = false;
		this.renameInput = input;
		this.pathEl.replaceWith(input);
		input.focus();
		input.select();
		input.addEventListener("keydown", (event) => {
			if (event.key === "Enter") {
				event.preventDefault();
				event.stopPropagation();
				void this.commitRename();
			} else if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				this.cancelRename();
			}
		});
		input.addEventListener("blur", () => {
			void this.commitRename();
		});
	}

	private cancelRename(): void {
		const input = this.renameInput;
		this.renameInput = null;
		if (!input) return;
		input.replaceWith(this.pathEl);
	}

	private async commitRename(): Promise<void> {
		const input = this.renameInput;
		const current = this.options.text.note(this.options.noteId)?.path;
		if (!input || !current) return;
		this.renameInput = null;
		const next = normalizeNotePath(input.value, current);
		input.replaceWith(this.pathEl);
		if (!next || next === current) {
			this.pathEl.textContent = current;
			return;
		}
		try {
			await this.options.ctx.commands.run({
				plugin: "text",
				name: "rename",
				args: { id: this.options.noteId, to: next },
			});
			this.pathEl.textContent = next;
			this.setStatus("文件已重命名");
		} catch (error) {
			this.pathEl.textContent = current;
			this.setStatus(
				error instanceof Error ? error.message : "重命名失败",
				false,
				true,
			);
		}
	}

	private async openHistory(): Promise<void> {
		const versions = await this.options.text.historyVersions(
			this.options.noteId,
		);
		const overlay = this.options.screen.overlay({
			label: "文件历史",
			className: "skein-history-overlay",
		});
		const panel = document.createElement("div");
		panel.className = "skein-history";
		const head = document.createElement("div");
		head.className = "skein-history-head";
		head.textContent = `文件历史 · ${versions.length} 个版本`;
		const body = document.createElement("div");
		body.className = "skein-history-body";
		const list = document.createElement("div");
		list.className = "skein-history-list";
		const preview = document.createElement("div");
		preview.className = "skein-history-preview";
		preview.textContent =
			versions.length === 0
				? "还没有历史版本；保存时开始记录。"
				: "选择一个版本查看。";
		const actions = document.createElement("div");
		actions.className = "skein-history-actions";
		let selected: string | null = null;
		const restore = document.createElement("button");
		restore.type = "button";
		restore.className = "skein-editor-save";
		restore.textContent = "恢复此版本";
		restore.disabled = true;
		restore.addEventListener("click", () => {
			if (!selected) return;
			void (async () => {
				try {
					const source = await this.options.text.restoreHistory(
						this.options.noteId,
						selected!,
					);
					this.options.session.replaceAll(source);
					this.setStatus("已恢复历史版本");
					overlay.close();
					this.options.screen.toast("已恢复；再保存会覆盖当前文件");
				} catch (error) {
					this.options.screen.toast(
						error instanceof Error ? error.message : "恢复失败",
					);
				}
			})();
		});
		actions.append(restore);
		for (const version of versions) {
			const item = document.createElement("button");
			item.type = "button";
			item.className = "skein-history-item";
			const label = document.createElement("b");
			label.textContent = formatTime(version.at);
			const meta = document.createElement("span");
			meta.textContent = `${Math.max(1, Math.round(version.size / 1024))} KB`;
			item.append(label, meta);
			item.addEventListener("click", () => {
				selected = version.path;
				restore.disabled = false;
				for (const active of list.querySelectorAll(".is-active"))
					active.classList.remove("is-active");
				item.classList.add("is-active");
				void this.options.text.historyRead(version.path).then((source) => {
					preview.textContent = source ?? "读取失败";
				});
			});
			list.append(item);
		}
		body.append(list, preview);
		panel.append(head, body, actions);
		overlay.element.append(panel);
	}

	get isDirty(): boolean {
		return this.options.session.dirty;
	}

	dispose(): void {
		if (this.disposed) return;
		this.disposed = true;
		if (this.timer !== null) clearTimeout(this.timer);
		if (this.blocksTimer !== null) clearTimeout(this.blocksTimer);
		this.unsubscribe();
		this.unwatch();
		this.options.session.detach(this);
		this.view?.destroy();
		this.view = null;
		this.element.remove();
	}
}
