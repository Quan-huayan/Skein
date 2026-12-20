import type { Index, IndexEntry } from "@skein/core-capability-contract";
import type {
	EntityId,
	EntityRef,
	Hash,
	Meta,
	Node,
	Point,
	RenderContext,
	RoleAdapter,
	Screen,
	Storage,
	StorageEvent,
	UI,
	Workspace,
	WorkspaceDoc,
} from "@skein/protocol";
import { type Context, Service } from "cordis";
import { AssetStore } from "./content/assets.js";
import { DraftStore, HistoryStore } from "./content/history.js";
import type { NoteHost } from "./contract.js";
import {
	type BlockLocator,
	type ParsedBlock,
	parseBlocks,
	resolveBlockLocator,
	snippet,
} from "./domain/blocks.js";
import {
	emptyIdMap,
	encodeIdMap,
	IDS_PATH,
	type IdMap,
	parseIdMap,
	withoutId,
	withPath,
} from "./domain/ids.js";
import { escapeHtml, renderMarkdown } from "./domain/markdown.js";
import { newNoteSource, parseNote, titleFromPath } from "./domain/md.js";

export const CARD_SIZE = { w: 240, h: 150 };

/** 画布上同一张笔记的四种形态；形态存在 node.state.card.form，不进 md。 */
export type NoteForm =
	| "card"
	| "compact"
	| "node"
	| "sticky"
	| "folder"
	| "preview"
	| "cover";

export const NOTE_FORM_ORDER: readonly NoteForm[] = [
	"card",
	"compact",
	"node",
	"sticky",
	"folder",
	"preview",
	"cover",
];

export const NOTE_FORM_SIZES: Record<NoteForm, { w: number; h: number }> = {
	card: { ...CARD_SIZE },
	compact: { w: 240, h: 56 },
	/** 概念节点按标题长度取圆 / 胶囊，这里只是兜底尺寸。 */
	node: { w: 100, h: 100 },
	sticky: { w: 220, h: 180 },
	folder: { w: 260, h: 140 },
	preview: { w: 380, h: 320 },
	cover: { w: 280, h: 180 },
};

/** 概念节点的尺寸：短标题是圆，长标题是胶囊；同一套规则也给 measure / command 用。 */
export function conceptNodeSize(title: string): { w: number; h: number } {
	const weight = [...title].reduce(
		(total, char) => total + (/[\u4e00-\u9fff]/.test(char) ? 2 : 1),
		0,
	);
	if (weight <= 14) return { w: 100, h: 100 };
	return { w: Math.max(168, Math.min(320, weight * 7 + 40)), h: 48 };
}

export const NOTE_FORM_LABELS: Record<NoteForm, string> = {
	card: "卡片",
	compact: "紧凑",
	node: "概念节点",
	sticky: "便签",
	folder: "文件夹",
	preview: "预览",
	cover: "封面",
};

export const NOTE_FORM_GLYPHS: Record<NoteForm, string> = {
	card: "▤",
	compact: "▬",
	node: "○",
	sticky: "▨",
	folder: "▱",
	preview: "▦",
	cover: "▣",
};

const noteFormOf = (node: Node): NoteForm => {
	const card = node.state?.card;
	if (typeof card !== "object" || card === null) return "card";
	const form = (card as { form?: unknown }).form;
	return form === "compact" ||
		form === "node" ||
		form === "sticky" ||
		form === "folder" ||
		form === "preview" ||
		form === "cover"
		? form
		: "card";
};
const GRID_GAP_X = 272;
const GRID_GAP_Y = 186;
const GRID_MARGIN = 80;
const GRID_COLS = 4;

export interface NoteState {
	id: EntityId;
	path: string;
	title: string;
	excerpt: string;
	source: string;
	missing: boolean;
}

export interface BlockView {
	text: string;
	heading: string;
	noteTitle: string;
	notePath: string;
	missing: boolean;
}

export class SaveConflictError extends Error {
	readonly code = "conflict";
	constructor() {
		super("写入冲突：文件已被外部修改");
		this.name = "SaveConflictError";
	}
}

const BLOCK_SIZE = { w: 240, h: 120 };

const OPERATION = Symbol.for("skein.operation");

export const encoder = new TextEncoder();
const decoder = new TextDecoder();

const isNotePath = (path: string): boolean =>
	path.toLowerCase().endsWith(".md") &&
	!path.startsWith(".skein/") &&
	!path.startsWith(".obsidian/") &&
	!path.startsWith("history/") &&
	path !== "workspace.json";

const isEntityRef = (ref: unknown): ref is EntityRef =>
	typeof ref === "object" &&
	ref !== null &&
	typeof (ref as { id?: unknown }).id === "string";

const asRecord = (value: unknown): Record<string, unknown> =>
	typeof value === "object" && value !== null
		? (value as Record<string, unknown>)
		: {};

const asString = (value: unknown): string | undefined =>
	typeof value === "string" && value ? value : undefined;

const asPoint = (value: unknown): Point | undefined => {
	const record = asRecord(value);
	const x = record.x;
	const y = record.y;
	if (
		typeof x === "number" &&
		typeof y === "number" &&
		Number.isFinite(x) &&
		Number.isFinite(y)
	) {
		return { x, y };
	}
	return undefined;
};

const asLocator = (value: unknown): BlockLocator | undefined => {
	const record = asRecord(value);
	const heading =
		typeof record.heading === "string" ? record.heading : undefined;
	const index = record.index;
	const hash = record.hash;
	if (
		heading === undefined ||
		typeof index !== "number" ||
		typeof hash !== "string"
	)
		return undefined;
	if (!Number.isInteger(index) || index < 0 || !hash) return undefined;
	return { heading, index, hash };
};

const randomId = (): string => globalThis.crypto.randomUUID();

let styleInjected = false;
const CSS = `
.skein-card { position: relative; display: flex; flex-direction: column; gap: 7px; padding: 14px 16px;
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-m); overflow: hidden; cursor: grab; user-select: none;
  box-shadow: var(--skein-shadow-1); transition: border-color .12s ease, background .12s ease; }
.skein-card:hover { border-color: var(--skein-border-strong); background: var(--skein-bg-elevated); }
.skein-card-title { font-size: 14px; font-weight: 600; color: var(--skein-text); line-height: 1.35;
  letter-spacing: -.005em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-right: 22px; }
.skein-card-excerpt { color: var(--skein-text-muted); font-size: 13px; line-height: 1.55;
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.skein-card-path { margin-top: auto; color: var(--skein-text-faint); font: 10.5px/1.4 var(--skein-font-mono);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-card-foot { margin-top: auto; display: flex; align-items: center; gap: 8px; }
.skein-card-foot .skein-card-path { margin-top: 0; flex: 1; }
.skein-card-port { position: absolute; right: -7px; top: 50%; width: 14px; height: 14px;
  margin-top: -7px; border-radius: 50%; background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border-strong); cursor: crosshair; opacity: .55;
  transition: opacity .12s ease, background .12s ease; }
.skein-card:hover .skein-card-port { opacity: 1; }
.skein-card-port:hover, .skein-card-port:focus-visible { background: var(--skein-accent);
  border-color: var(--skein-accent); outline: 2px solid var(--skein-accent-soft); outline-offset: 2px; }
.skein-card-connect { flex: none; color: var(--skein-accent); background: transparent;
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s); padding: 3px 8px;
  font: 11px/1.35 var(--skein-font-ui); cursor: pointer; opacity: .65;
  transition: opacity .12s ease, background .12s ease; }
.skein-card:hover .skein-card-connect { opacity: 1; }
.skein-card-connect:hover { background: var(--skein-accent-soft); border-color: var(--skein-accent-line); color: var(--skein-accent-hover); }
.skein-card-missing { border-style: dashed; border-color: var(--skein-danger); }
.skein-card-missing .skein-card-title { color: var(--skein-danger); }
.skein-shortcut { display: flex; align-items: center; gap: 8px; padding: 0 12px;
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-m); cursor: grab; user-select: none; overflow: hidden;
  color: var(--skein-text); font-size: 12.5px; }
.skein-shortcut:hover { border-color: var(--skein-border-strong); background: var(--skein-bg-elevated); }
.skein-shortcut-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--skein-accent); flex: none; }
.skein-shortcut-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-shortcut.skein-card-missing { border-style: dashed; border-color: var(--skein-danger); }
.skein-shortcut.skein-card-missing .skein-shortcut-dot { background: var(--skein-danger); }
.skein-block-card { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px;
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-border);
  border-left: 3px solid var(--skein-accent); border-radius: var(--skein-radius-m);
  overflow: hidden; cursor: grab; user-select: none; }
.skein-block-card:hover { border-color: var(--skein-border-strong); background: var(--skein-bg-elevated); }
.skein-block-text { color: var(--skein-text); font-size: 13px; line-height: 1.55;
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.skein-block-source { margin-top: auto; color: var(--skein-text-faint); font: 10.5px/1.4 var(--skein-font-mono);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-block-missing { border-style: dashed; border-color: var(--skein-danger); }
.skein-note-row, .skein-block-row { gap: 11px; padding: 8px 12px;
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-border);
  border-radius: var(--skein-radius-m); box-shadow: var(--skein-shadow-1);
  transition: border-color .12s ease, background .12s ease; }
.skein-note-row:hover, .skein-block-row:hover { border-color: var(--skein-border-strong);
  background: var(--skein-bg-elevated); }
.skein-note-row:focus-visible, .skein-block-row:focus-visible { outline: 2px solid var(--skein-accent);
  outline-offset: -2px; }
.skein-row-main { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 2px; }
.skein-row-sub { display: flex; align-items: baseline; gap: 8px; min-width: 0; color: var(--skein-text-faint);
  font-size: 11px; line-height: 1.35; }
.skein-row-path { flex: none; max-width: 46%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font: 10.5px/1.4 var(--skein-font-mono); }
.skein-row-excerpt { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skein-row-badge { flex: none; color: var(--skein-accent); background: var(--skein-accent-soft);
  border: 1px solid var(--skein-accent-line); border-radius: 999px; padding: 2px 7px;
  font: 10px/1.3 var(--skein-font-ui); white-space: nowrap; }
.skein-row-action { flex: none; color: var(--skein-text-muted); background: var(--skein-bg-alt);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s); padding: 5px 9px;
  font: 11px/1.1 var(--skein-font-ui); cursor: pointer; transition: opacity .12s ease, color .12s ease,
  background .12s ease, border-color .12s ease; }
.skein-row-action:hover { color: var(--skein-text); background: var(--skein-bg-hover); border-color: var(--skein-border-strong); }
.skein-row-action:focus-visible { outline: 2px solid var(--skein-accent); outline-offset: 1px; }
.skein-note-row[data-stowed="true"] .skein-row-action { opacity: .8; }
.skein-row-missing { border-style: dashed; border-color: var(--skein-danger); }
.skein-row-missing .skein-row-title { color: var(--skein-danger); }
.skein-block-row .skein-row-title { font-weight: 500; }
@media (hover: hover) {
  .skein-row .skein-row-action { opacity: 0; }
  .skein-row:hover .skein-row-action, .skein-row:focus-within .skein-row-action,
  .skein-row-action:focus-visible, .skein-row[data-stowed="true"] .skein-row-action { opacity: .85; }
  .skein-row:hover .skein-row-action:hover { opacity: 1; }
}
@media (max-width: 620px) {
  .skein-row-excerpt { display: none; }
  .skein-row-badge { display: none; }
}
.skein-confirm { width: min(400px, calc(100vw - 32px)); padding: 20px;
  background: var(--skein-bg-secondary); color: var(--skein-text);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-l);
  box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.55 var(--skein-font-ui); }
.skein-confirm-title { margin: 0 0 8px; font-size: 16px; font-weight: 650; }
.skein-confirm-desc { margin: 0 0 18px; color: var(--skein-text-muted); font-size: 12.5px; }
.skein-confirm-path { color: var(--skein-text); font: 11px/1.5 var(--skein-font-mono);
  overflow-wrap: anywhere; }
.skein-confirm-actions { display: flex; justify-content: flex-end; gap: 8px; }
.skein-confirm-actions button { padding: 6px 13px; border-radius: var(--skein-radius-m);
  font: 12px/1.2 var(--skein-font-ui); cursor: pointer; }
.skein-confirm-cancel { color: var(--skein-text); background: transparent; border: 1px solid var(--skein-border); }
.skein-confirm-cancel:hover { background: var(--skein-bg-hover); }
.skein-confirm-delete { color: var(--skein-bg); background: var(--skein-danger); border: 1px solid var(--skein-danger); }
.skein-confirm-delete:hover { filter: brightness(1.08); }
.skein-card-delete { flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 20px; height: 20px; padding: 0; color: var(--skein-text-faint); background: transparent;
  border: 1px solid transparent; border-radius: var(--skein-radius-s); font: 11px/1 var(--skein-font-ui);
  cursor: pointer; opacity: .35; transition: opacity .12s ease, color .12s ease, background .12s ease; }
.skein-card:hover .skein-card-delete, .skein-card-delete:focus-visible { opacity: .8; }
.skein-card-delete:hover { color: var(--skein-danger); background: var(--skein-danger-soft); opacity: 1; }
.skein-card-delete.is-floating { position: absolute; right: 8px; bottom: 8px; z-index: 3; }
.skein-card[data-form="node"] .skein-card-delete.is-floating,
.skein-card[data-form="compact"] .skein-card-delete.is-floating { bottom: 6px; right: 6px; }

.skein-card-form { position: absolute; top: 8px; right: 8px; z-index: 3; display: inline-flex;
  align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0;
  color: var(--skein-text-muted); background: var(--skein-bg-secondary);
  border: 1px solid var(--skein-border); border-radius: var(--skein-radius-s);
  font: 12px/1 var(--skein-font-ui); cursor: pointer; opacity: .35;
  transition: opacity .12s ease, color .12s ease, background .12s ease; }
.skein-card:hover .skein-card-form, .skein-card-form:focus-visible { opacity: .85; }
.skein-card-form:hover { color: var(--skein-text); background: var(--skein-bg-hover); opacity: 1; }
.skein-card[data-form="node"] { padding: 10px 14px; gap: 0; align-items: center; justify-content: center;
  text-align: center; background: var(--skein-accent-soft); border-color: var(--skein-accent-line);
  border-radius: 999px; box-shadow: none; }
.skein-card[data-form="node"]:hover { background: var(--skein-accent-soft);
  border-color: var(--skein-accent); box-shadow: 0 0 0 4px var(--skein-accent-soft); }
.skein-card[data-form="node"] .skein-card-title { padding-right: 22px; font-size: 13px; font-weight: 600;
  line-height: 1.35; }
.skein-card[data-form="node"].skein-card-node-round { padding: 12px; border-radius: 50%; }
.skein-card[data-form="node"].skein-card-node-round .skein-card-title { padding-right: 0;
  white-space: normal; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical;
  overflow-wrap: anywhere; }
.skein-card[data-form="node"] .skein-card-form { top: 4px; right: 4px; opacity: .25; }
.skein-card[data-form="node"] .skein-card-delete.is-floating,
.skein-card[data-form="compact"] .skein-card-delete.is-floating { opacity: .22; }
@media (hover: hover) {
  /* 指针设备下，节点形态只在 hover / focus 时露出右上角按钮，默认画面更安静。 */
  .skein-card[data-form="node"] .skein-card-form,
  .skein-card[data-form="node"] .skein-card-delete.is-floating { opacity: 0; }
  .skein-card[data-form="node"]:hover .skein-card-form,
  .skein-card[data-form="node"]:hover .skein-card-delete.is-floating,
  .skein-card[data-form="node"] .skein-card-form:focus-visible,
  .skein-card[data-form="node"] .skein-card-delete:focus-visible { opacity: .85; }
  .skein-link-node .skein-link-connect { opacity: 0; }
  .skein-link-node:hover .skein-link-connect,
  .skein-link-connect:focus-visible { opacity: 1; }
}
.skein-card[data-form="sticky"] { padding: 12px 14px; gap: 6px; background: var(--skein-warning-soft);
  border-color: color-mix(in srgb, var(--skein-warning) 42%, transparent);
  border-radius: 3px 3px 3px 14px; box-shadow: 0 8px 20px rgba(0,0,0,.18); }
.skein-card[data-form="sticky"]:hover { background: var(--skein-warning-soft);
  border-color: var(--skein-warning); }
.skein-card[data-form="sticky"]::after { content: ''; position: absolute; right: 0; bottom: 0;
  width: 20px; height: 20px; pointer-events: none; background:
    linear-gradient(135deg, transparent 49%, var(--skein-bg) 50%); }
.skein-card[data-form="sticky"] .skein-card-title { color: var(--skein-warning); }
.skein-card-sticky-body { color: var(--skein-text) !important; font-size: 12.5px;
  -webkit-mask-image: linear-gradient(180deg, #000 78%, transparent 100%);
  mask-image: linear-gradient(180deg, #000 78%, transparent 100%); }
.skein-card[data-form="folder"] { overflow: visible; padding: 20px 16px 12px; gap: 6px;
  border-color: var(--skein-border-strong); border-radius: 3px 8px 8px 8px; }
.skein-card[data-form="folder"]::before { content: ''; position: absolute; left: -1px; top: -11px;
  width: 108px; height: 12px; background: var(--skein-accent-soft);
  border: 1px solid var(--skein-accent-line); border-bottom: 0;
  border-radius: 5px 5px 0 0; }
.skein-card[data-form="folder"] .skein-card-title { font-size: 14px; }
.skein-card[data-form="compact"] { padding: 0 42px 0 14px; justify-content: center; gap: 2px; }
.skein-card[data-form="compact"] .skein-card-title { padding-right: 0; font-size: 13px; }
.skein-card[data-form="compact"] .skein-card-form { top: 50%; transform: translateY(-50%); }
.skein-card[data-form="preview"] { padding: 12px 14px 10px; gap: 7px; }
.skein-card[data-form="preview"] .skein-card-title { font-size: 15px; }
.skein-card-preview-body { flex: 1; min-height: 0; overflow: hidden; color: var(--skein-text-muted);
  font-size: 12.5px; line-height: 1.62; white-space: pre-wrap; overflow-wrap: anywhere;
  -webkit-mask-image: linear-gradient(180deg, #000 72%, transparent 100%);
  mask-image: linear-gradient(180deg, #000 72%, transparent 100%); }
.skein-card[data-form="cover"] { padding: 0; border-color: var(--skein-border-strong); background: var(--skein-bg-secondary); }
.skein-card-cover { position: absolute; inset: 0; overflow: hidden;
  background: radial-gradient(120% 120% at 15% 0%, var(--skein-accent-soft), transparent 60%),
    linear-gradient(135deg, var(--skein-bg-elevated), var(--skein-bg-secondary)); }
.skein-card-cover img { display: block; width: 100%; height: 100%; object-fit: cover; }
.skein-card-cover-shade { position: absolute; inset: 0;
  background: linear-gradient(180deg, rgba(0,0,0,.04) 20%, rgba(0,0,0,.78) 100%); }
.skein-card-cover-body { position: absolute; inset: 0; z-index: 1; display: flex;
  flex-direction: column; justify-content: flex-end; gap: 4px; padding: 14px; }
.skein-card[data-form="cover"] .skein-card-title { color: #fff; font-size: 16px;
  padding-right: 24px; text-shadow: 0 1px 8px rgba(0,0,0,.55); }
.skein-card[data-form="cover"] .skein-card-path { color: rgba(255,255,255,.72); margin-top: 0; }
.skein-card[data-form="cover"] .skein-card-form { color: #fff; background: rgba(0,0,0,.38);
  border-color: rgba(255,255,255,.24); }
.skein-card[data-form="cover"] .skein-card-port { border-color: rgba(255,255,255,.5); }
`;

function injectStyle(): void {
	if (styleInjected || typeof document === "undefined") return;
	styleInjected = true;
	const style = document.createElement("style");
	style.id = "skein-text-style";
	style.textContent = CSS;
	document.head.appendChild(style);
}

export class TextService extends Service implements NoteHost {
	private ids: IdMap = emptyIdMap();
	private idsHash: Hash | null = null;
	private idsDirty = false;
	private idsBroken = false;
	private readonly deleting = new Set<EntityId>();
	private readonly byPath = new Map<string, EntityId>();
	private readonly notes = new Map<EntityId, NoteState>();
	private readonly disposers: Array<() => void> = [];
	private invalidateTimer: ReturnType<typeof setTimeout> | null = null;
	private iterator: AsyncIterator<StorageEvent> | null = null;
	private stopped = false;
	private noteFolder = "notes";

	readonly assets: AssetStore;
	readonly history: HistoryStore;
	readonly drafts: DraftStore;
	constructor(
		ctx: Context,
		private readonly storage: Storage,
		private readonly ui: UI,
		private readonly workspace: Workspace,
		private readonly index: Index,
		private readonly meta: Meta,
		private readonly screen: Screen,
	) {
		super(ctx, "notes");
		this.assets = new AssetStore(ctx, storage);
		this.history = new HistoryStore(ctx, storage);
		this.drafts = new DraftStore(meta);
	}

	async init(): Promise<void> {
		await this.loadIds();
		await this.loadObsidianConfig();
		await this.loadCalloutFolds();
		await this.scan();
		this.registerUi();
		this.registerCommands();
		this.startWatch();
		await this.reconcileSeed();
		await this.refreshIndex();
		// workspace 先于 text 投影；adapter 注册后要重新画一遍卡片。
		this.ui.invalidate();
	}

	/** `.obsidian/` 只读：只取新文件位置，永远不回写。 */
	private async loadObsidianConfig(): Promise<void> {
		const file = await this.storage.read(".obsidian/app.json");
		if (!file) return;
		try {
			const config = JSON.parse(decoder.decode(file.bytes)) as {
				newFileLocation?: unknown;
				newFileFolderPath?: unknown;
			};
			if (
				config.newFileLocation === "folder" &&
				typeof config.newFileFolderPath === "string"
			) {
				const folder = config.newFileFolderPath
					.trim()
					.replace(/^\/+|\/+$/g, "");
				if (folder && !folder.split("/").includes(".."))
					this.noteFolder = folder;
			}
		} catch {
			this.ctx.logger.warn(".obsidian/app.json 无法解析；忽略新文件位置");
		}
	}

	private linkTargets(): Map<string, EntityId> {
		const result = new Map<string, EntityId>();
		const put = (key: string, id: EntityId): void => {
			const normalized = key.trim().toLowerCase().replace(/\.md$/i, "");
			if (normalized && !result.has(normalized)) result.set(normalized, id);
		};
		for (const note of [...this.notes.values()].sort((a, b) =>
			a.path.localeCompare(b.path),
		)) {
			if (note.missing) continue;
			put(note.title, note.id);
			put(titleFromPath(note.path), note.id);
			put(note.path.replace(/\.md$/i, ""), note.id);
		}
		return result;
	}

	/** 索引是 Derived：从当前 Data 重算；删掉 meta 后下次启动会重建。 */
	async refreshIndex(): Promise<void> {
		const targets = this.linkTargets();
		const entries: IndexEntry[] = [];
		const stale: EntityId[] = [];
		for (const note of this.notes.values()) {
			if (note.missing) {
				stale.push(note.id);
				continue;
			}
			const parsed = parseNote(
				note.source,
				note.title || titleFromPath(note.path),
			);
			const links = [
				...new Set(
					parsed.links
						.map((link) =>
							targets.get(
								link.target.trim().toLowerCase().replace(/\.md$/i, ""),
							),
						)
						.filter((id): id is EntityId => id !== undefined),
				),
			];
			entries.push({
				key: note.id,
				kind: "note",
				title: note.title,
				text: `${note.title}\n${note.source}`,
				...(links.length > 0 ? { links } : {}),
				meta: { path: note.path },
			});
		}
		await this.index.put(entries);
		if (stale.length > 0) await this.index.delete(stale);
	}

	async dispose(): Promise<void> {
		this.stopped = true;
		if (this.invalidateTimer !== null) clearTimeout(this.invalidateTimer);
		for (const dispose of this.disposers.splice(0)) dispose();
		await this.iterator?.return?.();
		await this.saveIds().catch(() => undefined);
	}

	note(id: EntityId): NoteState | undefined {
		return this.notes.get(id);
	}

	/** 供测试与后续 explorer 用：id → 当前路径。 */
	pathOf(id: EntityId): string | undefined {
		return this.ids.notes[id]?.path;
	}

	private calloutFolds: Record<string, Record<string, boolean>> | null = null;

	private async loadCalloutFolds(): Promise<void> {
		const stored = await this.meta
			.get<Record<string, Record<string, boolean>>>("editor.callout.folds")
			.catch(() => undefined);
		this.calloutFolds = stored && typeof stored === "object" ? stored : {};
	}

	/**
	 * 嵌入的 callout 带 `<sourceNoteId>|type|title` 前缀：折叠态跟着来源笔记走，
	 * 同一篇笔记在宿主里和单独打开时是同一个状态。
	 */
	private foldTarget(
		noteId: EntityId,
		key: string,
	): { noteId: EntityId; key: string } {
		const scoped =
			/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\|(.*)$/i.exec(
				key,
			);
		if (scoped?.[1] && scoped[2]) return { noteId: scoped[1], key: scoped[2] };
		return { noteId, key };
	}

	/** callout 折叠态：默认由源码 `+/-` 决定，用户点击后覆盖并进 Meta。 */
	calloutFolded(noteId: EntityId, key: string): boolean | undefined {
		const target = this.foldTarget(noteId, key);
		const value = this.calloutFolds?.[target.noteId]?.[target.key];
		return typeof value === "boolean" ? value : undefined;
	}

	async setCalloutFolded(
		noteId: EntityId,
		key: string,
		folded: boolean,
	): Promise<void> {
		if (this.calloutFolds === null) await this.loadCalloutFolds();
		const target = this.foldTarget(noteId, key);
		const next = { ...(this.calloutFolds ?? {}) };
		const note = { ...(next[target.noteId] ?? {}) };
		if (folded) note[target.key] = true;
		else delete note[target.key];
		if (Object.keys(note).length > 0) next[target.noteId] = note;
		else delete next[target.noteId];
		this.calloutFolds = next;
		await this.meta.set("editor.callout.folds", next).catch(() => undefined);
	}

	/** wikilink 目标 → note id；标题、路径、文件名都认。 */
	resolveLink(target: string): EntityId | undefined {
		const key = target.trim().toLowerCase().replace(/\.md$/i, "");
		return this.linkTargets().get(key);
	}

	/**
	 * 嵌入：note / heading / 图片。返回 HTML；depth 限制递归。
	 * 只给预览用，不写回 md。
	 */
	embedHtml(target: string, depth = 0): string | null {
		if (depth > 3) return '<span class="skein-md-embed-note">…</span>';
		if (/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(target)) {
			return `<img data-vault-src="${escapeHtml(target)}" alt="${escapeHtml(
				target.split("/").at(-1) ?? "",
			)}" loading="lazy" class="skein-md-embed-image" />`;
		}
		const [link = "", fragment = ""] = target.split("#");
		const id = this.resolveLink(link || target);
		if (id === undefined) return null;
		const note = this.notes.get(id);
		if (!note || note.missing) return null;

		// 块级嵌入：![[note#^id]]。优先匹配块末尾的 ^id，其次退到内部短哈希。
		if (fragment.startsWith("^")) {
			const ref = fragment.slice(1).trim();
			const block = blockByRef(note.source, ref);
			if (!block) {
				return `<div class="skein-md-embed-block is-missing">块已失效：${escapeHtml(ref)}</div>`;
			}
			return `<div class="skein-md-embed-block" data-embed-block="${escapeHtml(
				ref,
			)}" data-callout-scope="${note.id}">${renderMarkdown(block.text)}</div>`;
		}

		let source = note.source;
		if (fragment.trim()) source = section(source, fragment.trim()) ?? source;
		return `<div class="skein-md-embed-note" data-embed-note="${note.id}" data-callout-scope="${
			note.id
		}"><div class="skein-md-embed-title">${escapeHtml(note.title)}</div>${renderMarkdown(source)}</div>`;
	}

	/** 历史版本列表 / 读取 / 恢复（恢复前先给当前内容拍一版）。 */
	async historyVersions(
		id: EntityId,
	): Promise<Array<{ path: string; at: number; size: number }>> {
		return this.history.list(id);
	}

	async historyRead(path: string): Promise<string | null> {
		return this.history.read(path);
	}

	async restoreHistory(id: EntityId, versionPath: string): Promise<string> {
		const source = await this.history.read(versionPath);
		if (source === null) throw new Error("历史版本已丢失");
		const note = this.notes.get(id);
		if (!note || note.missing) throw new Error("笔记文件缺失");
		const current = await this.storage.read(note.path);
		if (!current) throw new Error("当前文件缺失");
		await this.saveNote(id, source, current.hash, { forceSnapshot: true });
		return source;
	}

	private async loadIds(): Promise<void> {
		const file = await this.storage.read(IDS_PATH);
		if (!file) return;
		this.idsHash = file.hash;
		const parsed = parseIdMap(decoder.decode(file.bytes));
		if (!parsed) {
			this.idsBroken = true;
			this.ctx.logger.warn(
				`${IDS_PATH} 无法解析；本次不覆盖它，缺映射的文件会分配新 id`,
			);
			return;
		}
		this.ids = parsed;
	}

	private async saveIds(operation?: string): Promise<void> {
		if (!this.idsDirty) return;
		if (this.idsBroken) {
			this.ctx.logger.warn(`${IDS_PATH} 已损坏，拒绝覆盖`);
			return;
		}
		const storage =
			operation === undefined
				? this.storage
				: this.ctx.extend({ [OPERATION]: { id: operation } }).storage;
		const source = encodeIdMap(this.ids);
		try {
			const result = await storage.write(
				IDS_PATH,
				encoder.encode(source),
				this.idsHash === null ? undefined : { expectedHash: this.idsHash },
			);
			this.idsHash = result.hash;
			this.idsDirty = false;
		} catch (error) {
			this.idsDirty = true;
			this.ctx.logger.error(`写 ${IDS_PATH} 失败`, error);
		}
	}

	private createId(path: string): EntityId {
		const id = randomId();
		this.ids = withPath(this.ids, id, path);
		this.byPath.set(path, id);
		this.idsDirty = true;
		return id;
	}

	private async readNoteState(id: EntityId, path: string): Promise<NoteState> {
		const file = await this.storage.read(path);
		if (!file)
			return { id, path, title: "", excerpt: "", source: "", missing: true };
		const source = decoder.decode(file.bytes);
		const parsed = parseNote(source, titleFromPath(path));
		return {
			id,
			path,
			title: parsed.title,
			excerpt: parsed.excerpt,
			source,
			missing: false,
		};
	}

	private async scan(): Promise<void> {
		const files = (await this.storage.list(""))
			.map((entry) => entry.path)
			.filter(isNotePath)
			.sort();
		const seen = new Set(files);

		// 先建立 path → id；同一路径挂到多个 id（合并/旧映射）时保留第一个，其余丢弃并告警。
		this.byPath.clear();
		for (const id of Object.keys(this.ids.notes).sort()) {
			const entry = this.ids.notes[id];
			if (!entry) continue;
			const existing = this.byPath.get(entry.path);
			if (existing !== undefined && existing !== id) {
				this.ctx.logger.warn(
					`ids 重复：${entry.path} 同时属于 ${existing} 与 ${id}；丢弃后者`,
				);
				this.ids = withoutId(this.ids, id);
				this.idsDirty = true;
				continue;
			}
			this.byPath.set(entry.path, id);
		}

		for (const path of files) {
			const id = this.byPath.get(path) ?? this.createId(path);
			this.notes.set(id, await this.readNoteState(id, path));
		}

		// 文件没了，映射留着：ref 变 unresolved，卡片变占位；修复走手动重绑。
		for (const [id, entry] of Object.entries(this.ids.notes)) {
			if (entry && !seen.has(entry.path) && !this.notes.has(id)) {
				this.notes.set(id, {
					id,
					path: entry.path,
					title: "",
					excerpt: "",
					source: "",
					missing: true,
				});
			}
		}

		await this.saveIds();
	}

	/**
	 * P2 启动对账：首次铺卡要么完成、要么下次补完。
	 * 崩溃窗口：workspace 已落盘，但 text 还没铺卡。
	 */
	private async reconcileSeed(): Promise<void> {
		if (this.ids.seeded) return;
		const doc = this.workspace.doc();
		const noteNodes = this.noteNodeCount(doc);
		if (noteNodes > 0 || Object.keys(this.ids.notes).length === 0) {
			await this.markSeeded();
			return;
		}
		await this.seedFreshWorkspace();
		await this.markSeeded();
	}

	private async markSeeded(): Promise<void> {
		if (this.ids.seeded) return;
		this.ids = { ...this.ids, seeded: true };
		this.idsDirty = true;
		await this.saveIds();
	}

	private async seedFreshWorkspace(): Promise<void> {
		const doc = this.workspace.doc();
		const referenced = new Set<EntityId>();
		for (const node of Object.values(doc.nodes)) {
			// 只有画布卡片算「已铺卡」；editor 视图节点也是 ref note，但它是屏幕层。
			if (
				node.type === "note" &&
				isEntityRef(node.ref) &&
				node.ref.type === "note"
			)
				referenced.add(node.ref.id);
		}
		const candidates = [...this.notes.values()]
			.filter((note) => !note.missing && !referenced.has(note.id))
			.sort((a, b) => a.path.localeCompare(b.path));
		let slot = this.noteNodeCount(doc);
		const form = await this.defaultForm();
		for (const note of candidates) {
			const placement = this.gridPlacement(slot);
			await this.placeNode(note.id, placement, this.workspace, form);
			slot += 1;
		}
	}

	private noteNodeCount(doc: WorkspaceDoc): number {
		return Object.values(doc.nodes).filter(
			(node) =>
				node.type === "note" &&
				isEntityRef(node.ref) &&
				node.ref.type === "note",
		).length;
	}

	private gridPlacement(slot: number): Point {
		return {
			x: GRID_MARGIN + (slot % GRID_COLS) * GRID_GAP_X,
			y: GRID_MARGIN + Math.floor(slot / GRID_COLS) * GRID_GAP_Y,
		};
	}

	private nextPlacement(): Point {
		const doc = this.workspace.doc();
		const count = this.noteNodeCount(doc);
		const view = this.ui.box(doc.root);
		let base: Point;
		if (view.w > 0 && view.h > 0) {
			const camera = this.ui.camera(doc.root);
			base = {
				x: Math.round((view.w / 2 - camera.x) / camera.zoom - CARD_SIZE.w / 2),
				y: Math.round((view.h / 2 - camera.y) / camera.zoom - CARD_SIZE.h / 2),
			};
		} else {
			base = this.gridPlacement(count);
		}

		// 新卡片不能盖住已有卡片：从视口中心向外找第一个空位。
		const occupied = Object.values(doc.nodes)
			.map((node) => node.placement)
			.filter(
				(box): box is { x: number; y: number; w: number; h: number } =>
					box !== undefined,
			);
		const overlaps = (point: Point): boolean =>
			occupied.some(
				(box) =>
					point.x < box.x + box.w + 16 &&
					point.x + CARD_SIZE.w + 16 > box.x &&
					point.y < box.y + box.h + 16 &&
					point.y + CARD_SIZE.h + 16 > box.y,
			);
		if (!overlaps(base)) return base;
		for (let step = 1; step <= 48; step += 1) {
			const angle = step * 0.9;
			const radius = 34 * Math.sqrt(step);
			const candidate = {
				x: Math.round(base.x + Math.cos(angle) * radius),
				y: Math.round(base.y + Math.sin(angle) * radius),
			};
			if (!overlaps(candidate)) return candidate;
		}
		return base;
	}

	private async placeNode(
		id: EntityId,
		point: Point,
		workspace: Workspace = this.workspace,
		form: NoteForm = "card",
	): Promise<string> {
		const nodeId = `note-${id}`;
		const title = this.notes.get(id)?.title ?? "";
		const size =
			form === "node" ? conceptNodeSize(title) : { ...NOTE_FORM_SIZES[form] };
		const node: Node = {
			id: nodeId,
			type: "note",
			ref: { type: "note", id },
			placement: { x: point.x, y: point.y, w: size.w, h: size.h },
		};
		if (form !== "card") node.state = { card: { form } };
		await workspace.apply({
			op: "place",
			node,
			parent: this.workspace.doc().root,
		});
		return nodeId;
	}

	private async defaultForm(): Promise<NoteForm> {
		const value = await this.ctx.settings
			.get<NoteForm>("note.defaultForm")
			.catch(() => undefined);
		return value && NOTE_FORM_ORDER.includes(value) ? value : "card";
	}

	private nodeForId(id: EntityId): string | undefined {
		for (const node of Object.values(this.workspace.doc().nodes)) {
			if (
				node.type === "note" &&
				isEntityRef(node.ref) &&
				node.ref.type === "note" &&
				node.ref.id === id
			) {
				return node.id;
			}
		}
		return undefined;
	}

	/**
	 * NoteHost.create：给 PDF / 宏等上层一个不碰 storage 的建笔记入口。
	 * 正文和标题直接落盘；uuid 映射、索引、卡片位置沿用 createNote 的路径。
	 */
	async create(options: { title?: string; source?: string } = {}): Promise<{ id: EntityId; path: string }> {
		const title = options.title?.trim() || "未命名";
		const slug =
			title
				.toLowerCase()
				.replace(/[\\/:*?"<>|]+/g, " ")
				.replace(/[^\p{L}\p{N}\s_-]+/gu, "")
				.trim()
				.replace(/\s+/g, "-")
				.slice(0, 48) || "note";
		let path = "";
		for (let attempt = 0; attempt < 8; attempt += 1) {
			path = `${this.noteFolder}/${slug}-${randomId().slice(0, 6)}.md`;
			if (!(await this.storage.read(path))) break;
		}
		const operation = randomId();
		const opCtx = this.ctx.extend({ [OPERATION]: { id: operation } });
		const id = this.createId(path);
		await opCtx.storage.write(path, encoder.encode(options.source ?? newNoteSource(title)));
		this.notes.set(id, await this.readNoteState(id, path));
		await this.saveIds(operation);
		await this.refreshIndex();
		await this.placeNode(id, this.nextPlacement(), opCtx.workspace, await this.defaultForm());
		this.ctx.logger.info(`新建笔记 ${path}`);
		return { id, path };
	}

	async createNote(
		args?: unknown,
	): Promise<{ id: EntityId; path: string; nodeId: string }> {
		const point = asPoint(args);
		let path = "";
		for (let attempt = 0; attempt < 8; attempt += 1) {
			path = `${this.noteFolder}/untitled-${randomId().slice(0, 8)}.md`;
			if (!(await this.storage.read(path))) break;
		}
		const operation = randomId();
		const opCtx = this.ctx.extend({ [OPERATION]: { id: operation } });
		const id = this.createId(path);
		await opCtx.storage.write(path, encoder.encode(newNoteSource()));
		this.notes.set(id, await this.readNoteState(id, path));
		await this.saveIds(operation);
		await this.refreshIndex();
		const nodeId = await this.placeNode(
			id,
			point ?? this.nextPlacement(),
			opCtx.workspace,
			await this.defaultForm(),
		);
		this.ctx.logger.info(`新建笔记 ${path}`);
		return { id, path, nodeId };
	}

	async renameNote(id: EntityId, to: string): Promise<void> {
		const note = this.notes.get(id);
		if (!note || note.missing) throw new Error(`笔记不存在或文件缺失：${id}`);
		if (!to.toLowerCase().endsWith(".md"))
			throw new Error("目标必须是 .md 文件");
		if (this.byPath.has(to) && this.byPath.get(to) !== id)
			throw new Error(`目标路径已被占用：${to}`);
		const operation = randomId();
		const opCtx = this.ctx.extend({ [OPERATION]: { id: operation } });
		await opCtx.storage.rename(note.path, to);
		this.byPath.delete(note.path);
		this.byPath.set(to, id);
		this.ids = withPath(this.ids, id, to);
		this.idsDirty = true;
		this.notes.set(id, await this.readNoteState(id, to));
		await this.saveIds(operation);
		await this.refreshIndex();
		this.ui.invalidate();
	}

	/** P1 默认：手动重绑；不做哈希推断。 */
	async rebindNote(id: EntityId, path: string): Promise<void> {
		const file = await this.storage.read(path);
		if (!file) throw new Error(`目标文件不存在：${path}`);
		const other = this.byPath.get(path);
		if (other !== undefined && other !== id) {
			this.ctx.logger.warn(`重绑 ${path}：丢弃旧映射 ${other}`);
			this.ids = withoutId(this.ids, other);
			this.notes.delete(other);
		}
		this.byPath.set(path, id);
		this.ids = withPath(this.ids, id, path);
		this.idsDirty = true;
		this.notes.set(id, await this.readNoteState(id, path));
		await this.saveIds();
		await this.refreshIndex();
		this.ui.invalidate();
	}

	async placeNote(id: EntityId): Promise<void> {
		if (this.nodeForId(id) !== undefined) return;
		const note = this.notes.get(id);
		if (!note) throw new Error(`未知笔记：${id}`);
		await this.placeNode(id, this.nextPlacement(), this.workspace, await this.defaultForm());
	}

	sourceOf(id: EntityId): string | undefined {
		return this.notes.get(id)?.source;
	}

	async readNote(id: EntityId): Promise<{ source: string; hash: Hash } | null> {
		const note = this.notes.get(id);
		if (!note || note.missing) return null;
		const file = await this.storage.read(note.path);
		if (!file) return null;
		return { source: decoder.decode(file.bytes), hash: file.hash };
	}

	/** 写回是条件写：baseHash 是编辑器打开时读到的 hash，不匹配就不覆盖。 */
	async saveNote(
		id: EntityId,
		source: string,
		baseHash?: Hash,
		options: { forceSnapshot?: boolean; background?: boolean } = {},
	): Promise<Hash> {
		const note = this.notes.get(id);
		if (!note || note.missing) throw new Error(`笔记不存在或文件缺失：${id}`);
		const current = await this.storage.read(note.path);
		if (!current) throw new Error("文件已被删除，未写回");
		if (baseHash !== undefined && baseHash !== current.hash)
			throw new SaveConflictError();
		await this.history.snapshot(
			id,
			current.bytes,
			current.hash,
			options.forceSnapshot === true,
		);
		const result = await this.storage.write(note.path, encoder.encode(source), {
			expectedHash: current.hash,
		});
		this.notes.set(id, await this.readNoteState(id, note.path));
		await this.drafts.clear(id);
		// autosave 不重算索引 / 不重画画布：写长文时每 900ms 重建一次 10k 卡片不可接受。
		if (options.background !== true) {
			await this.refreshIndex();
			this.ui.invalidate();
		}
		return result.hash;
	}

	blockView(noteId: EntityId, locator: BlockLocator): BlockView | null {
		const note = this.notes.get(noteId);
		if (!note || note.missing) return null;
		const resolved = resolveBlockLocator(note.source, locator);
		if (!resolved) {
			return {
				text: "",
				heading: locator.heading,
				noteTitle: note.title,
				notePath: note.path,
				missing: true,
			};
		}
		return {
			text: resolved.text,
			heading: resolved.locator.heading,
			noteTitle: note.title,
			notePath: note.path,
			missing: false,
		};
	}

	async placeBlock(
		noteId: EntityId,
		locator: BlockLocator,
		point?: Point,
	): Promise<string> {
		const note = this.notes.get(noteId);
		if (!note || note.missing) throw new Error(`来源笔记不存在：${noteId}`);
		if (!resolveBlockLocator(note.source, locator))
			throw new Error("块定位失效，未放置");
		const nodeId = `block-${randomId().slice(0, 8)}`;
		const position = point ?? this.nextPlacement();
		await this.workspace.apply({
			op: "place",
			node: {
				id: nodeId,
				type: "block",
				ref: { type: "block", id: noteId, locator },
				placement: {
					x: position.x,
					y: position.y,
					w: BLOCK_SIZE.w,
					h: BLOCK_SIZE.h,
				},
			},
			parent: this.workspace.doc().root,
		});
		return nodeId;
	}

	private startWatch(): void {
		const iterator = this.storage.watch("**")[Symbol.asyncIterator]();
		this.iterator = iterator;
		void (async () => {
			while (!this.stopped) {
				const next = await iterator.next();
				if (next.done) break;
				await this.handleEvent(next.value);
			}
		})();
	}

	private async handleEvent(event: StorageEvent): Promise<void> {
		if (event.type === "delete") {
			const path = event.path ?? "";
			if (!isNotePath(path)) return;
			const id = this.byPath.get(path);
			if (id === undefined || this.deleting.has(id)) return;
			const note = this.notes.get(id);
			if (note) this.notes.set(id, { ...note, missing: true });
			await this.refreshIndex();
			this.scheduleInvalidate();
			return;
		}
		if (event.type === "rename") {
			const from = event.from ?? "";
			const to = event.to ?? "";
			if (!isNotePath(to) || to === IDS_PATH) return;
			const id = this.byPath.get(from);
			if (id === undefined) return;
			this.byPath.delete(from);
			this.byPath.set(to, id);
			this.ids = withPath(this.ids, id, to);
			this.idsDirty = true;
			this.notes.set(id, await this.readNoteState(id, to));
			await this.saveIds(event.operation);
			await this.refreshIndex();
			this.scheduleInvalidate();
			return;
		}
		const path = event.path ?? "";
		if (!isNotePath(path)) return;
		let id = this.byPath.get(path);
		if (id === undefined) id = this.createId(path);
		this.notes.set(id, await this.readNoteState(id, path));
		// 文件写入带 operation 时，ids.json 的顺带更新属于同一次操作；
		// 否则 createNote 自己的 saveIds 会因为 dirty 已清而跳过，operation 分组断掉。
		await this.saveIds(event.operation);
		await this.refreshIndex();
		this.scheduleInvalidate();
	}

	private scheduleInvalidate(): void {
		if (this.invalidateTimer !== null) return;
		this.invalidateTimer = setTimeout(() => {
			this.invalidateTimer = null;
			this.ui.invalidate();
		}, 40);
	}

	private registerUi(): void {
		injectStyle();
		this.disposers.push(
			this.ui.registerItemType("note", { supports: ["card", "shortcut", "row"] }),
		);
		const card: RoleAdapter = {
			measure: (node) => this.sizeForForm(node),
			render: (node, ctx) => this.renderCard(node, ctx),
			a11y: (node) => {
				const ref = node.ref;
				const note = isEntityRef(ref) ? this.notes.get(ref.id) : undefined;
				return {
					label: note?.title ? `笔记：${note.title}` : "缺失的笔记",
					role: "article",
				};
			},
			anchors: () => [
				{ x: 0, y: 0.5 },
				{ x: 1, y: 0.5 },
				{ x: 0.5, y: 0 },
				{ x: 0.5, y: 1 },
			],
			activate: (node) => {
				const ref =
					isEntityRef(node.ref) && node.ref.type === "note"
						? node.ref
						: undefined;
				return ref
					? { plugin: "text", name: "open", args: { id: ref.id } }
					: undefined;
			},
		};
		this.disposers.push(this.ui.registerRole("note", "card", card));

		const shortcut: RoleAdapter = {
			measure: () => ({ w: 132, h: 34 }),
			render: (node, ctx) => this.renderShortcut(node, ctx),
			a11y: (node) => {
				const ref = node.ref;
				const note = isEntityRef(ref) ? this.notes.get(ref.id) : undefined;
				return {
					label: note?.title ? `快捷方式：${note.title}` : "缺失的笔记快捷方式",
					role: "button",
				};
			},
			activate: (node) => {
				const ref =
					isEntityRef(node.ref) && node.ref.type === "note"
						? node.ref
						: undefined;
				return ref
					? { plugin: "text", name: "open", args: { id: ref.id } }
					: undefined;
			},
		};
		this.disposers.push(this.ui.registerRole("note", "shortcut", shortcut));

		const noteRow: RoleAdapter = {
			measure: (node, constraints) => ({
				w: Math.max(160, constraints.availW ?? 320),
				h: 62,
			}),
			render: (node, ctx) => this.renderNoteRow(node, ctx),
			a11y: (node) => {
				const ref = node.ref;
				const note = isEntityRef(ref) ? this.notes.get(ref.id) : undefined;
				return {
					label: note?.title ? `笔记：${note.title}` : "缺失的笔记",
					role: "listitem",
				};
			},
			activate: (node) => {
				const ref =
					isEntityRef(node.ref) && node.ref.type === "note"
						? node.ref
						: undefined;
				return ref
					? { plugin: "text", name: "open", args: { id: ref.id } }
					: undefined;
			},
		};
		this.disposers.push(this.ui.registerRole("note", "row", noteRow));

		this.disposers.push(
			this.ui.registerItemType("block", { supports: ["card", "row", "shortcut"] }),
		);
		const block: RoleAdapter = {
			measure: () => ({ ...BLOCK_SIZE }),
			render: (node, ctx) => this.renderBlock(node, ctx),
			a11y: (node) => {
				const ref = isEntityRef(node.ref) ? node.ref : undefined;
				const locator =
					ref?.type === "block" ? asLocator(ref.locator) : undefined;
				const view = ref && locator ? this.blockView(ref.id, locator) : null;
				return {
					label: view?.text ? `块：${snippet(view.text, 60)}` : "失效的块引用",
					role: "article",
				};
			},
			activate: (node) => {
				const ref =
					isEntityRef(node.ref) && node.ref.type === "block"
						? node.ref
						: undefined;
				return ref
					? { plugin: "text", name: "open", args: { id: ref.id } }
					: undefined;
			},
		};
		this.disposers.push(this.ui.registerRole("block", "card", block));

		const blockRow: RoleAdapter = {
			measure: (node, constraints) => ({
				w: Math.max(160, constraints.availW ?? 320),
				h: 58,
			}),
			render: (node, ctx) => this.renderBlockRow(node, ctx),
			a11y: (node) => {
				const ref = isEntityRef(node.ref) ? node.ref : undefined;
				const locator =
					ref?.type === "block" ? asLocator(ref.locator) : undefined;
				const view = ref && locator ? this.blockView(ref.id, locator) : null;
				return {
					label: view?.text ? `块：${snippet(view.text, 60)}` : "失效的块引用",
					role: "listitem",
				};
			},
			activate: (node) => {
				const ref =
					isEntityRef(node.ref) && node.ref.type === "block"
						? node.ref
						: undefined;
				return ref
					? { plugin: "text", name: "open", args: { id: ref.id } }
					: undefined;
			},
		};
		this.disposers.push(this.ui.registerRole("block", "row", blockRow));

		const blockShortcut: RoleAdapter = {
			measure: () => ({ w: 144, h: 34 }),
			render: (node, ctx) => this.renderBlockShortcut(node, ctx),
			a11y: (node) => {
				const ref = isEntityRef(node.ref) ? node.ref : undefined;
				const locator =
					ref?.type === "block" ? asLocator(ref.locator) : undefined;
				const view = ref && locator ? this.blockView(ref.id, locator) : null;
				return {
					label: view?.text ? `块：${snippet(view.text, 40)}` : "失效的块引用",
					role: "button",
				};
			},
			activate: (node) => {
				const ref =
					isEntityRef(node.ref) && node.ref.type === "block"
						? node.ref
						: undefined;
				return ref
					? { plugin: "text", name: "open", args: { id: ref.id } }
					: undefined;
			},
		};
		this.disposers.push(this.ui.registerRole("block", "shortcut", blockShortcut));
	}

	/** 当前 world 中这个节点的父链是否在容器 dock 里；只读 doc，不改形态。 */
	private isStowed(nodeId: string): boolean {
		const doc = this.workspace.doc();
		let current = nodeId;
		for (let depth = 0; depth < 64; depth += 1) {
			const parent = Object.values(doc.nodes).find((node) =>
				node.children?.includes(current),
			);
			if (!parent) return false;
			if (parent.type === "dock") return true;
			current = parent.id;
		}
		return false;
	}
	
	private appendRowAction(element: HTMLElement, node: Node, stowed: boolean): void {
		const button = document.createElement("button");
		button.type = "button";
		button.className = "skein-row-action";
		button.textContent = stowed ? "取出" : "收纳";
		button.title = stowed ? "从收纳槽取回画布" : "收进左上角收纳槽";
		button.setAttribute("aria-label", `${button.title}：${node.id}`);
		button.addEventListener("pointerdown", (event) => {
			event.stopPropagation();
		});
		button.addEventListener("click", (event) => {
			event.stopPropagation();
			event.preventDefault();
			void this.ctx.commands
				.run({
					plugin: "organize",
					name: stowed ? "unstow" : "stow",
					args: { id: node.id },
				})
				.catch((error: unknown) => {
					this.ctx.logger.warn("收纳命令不可用", error);
				});
		});
		element.append(button);
	}
	
	private rowOpenOnKey(element: HTMLElement, noteId: EntityId): void {
		element.tabIndex = 0;
		element.addEventListener("keydown", (event) => {
			if (event.target !== element) return;
			if (event.key !== "Enter" && event.key !== " ") return;
			event.preventDefault();
			event.stopPropagation();
			void this.ctx.commands
				.run({ plugin: "text", name: "open", args: { id: noteId } })
				.catch((error: unknown) => this.ctx.logger.warn("打开笔记失败", error));
		});
	}
	
	private renderNoteRow(node: Node, ctx: RenderContext): void {
		const element = ctx.element;
		element.replaceChildren();
		element.classList.add("skein-row", "skein-note-row");
		const ref = isEntityRef(node.ref) ? node.ref : undefined;
		const note = ref?.type === "note" ? this.notes.get(ref.id) : undefined;
		const stowed = this.isStowed(node.id);
		element.dataset.stowed = String(stowed);
		if (!note || note.missing) {
			element.classList.add("skein-row-missing");
			element.append(
				this.rowMain("文件缺失", note?.path ?? "笔记文件缺失", ""),
			);
			return;
		}
		element.dataset.noteId = note.id;
		const form = noteFormOf(node);
		element.dataset.form = form;
		const glyph = document.createElement("span");
		glyph.className = "skein-row-glyph";
		glyph.textContent = NOTE_FORM_GLYPHS[form];
		glyph.setAttribute("aria-hidden", "true");
		element.append(glyph, this.rowMain(note.title, note.path, note.excerpt));
		if (stowed) {
			const badge = document.createElement("span");
			badge.className = "skein-row-badge";
			badge.textContent = "收纳槽";
			element.append(badge);
		}
		this.appendRowAction(element, node, stowed);
		this.rowOpenOnKey(element, note.id);
	}
	
	private renderBlockRow(node: Node, ctx: RenderContext): void {
		const element = ctx.element;
		element.replaceChildren();
		element.classList.add("skein-row", "skein-block-row");
		const ref =
			isEntityRef(node.ref) && node.ref.type === "block" ? node.ref : undefined;
		const locator = asLocator(ref?.locator);
		const view = ref && locator ? this.blockView(ref.id, locator) : null;
		const stowed = this.isStowed(node.id);
		element.dataset.stowed = String(stowed);
		if (!view || view.missing) {
			element.classList.add("skein-row-missing");
			element.append(
				this.rowMain(
					view ? "块定位失效（内容已改）" : "来源笔记缺失",
					view?.notePath ?? "",
					"",
				),
			);
			return;
		}
		const glyph = document.createElement("span");
		glyph.className = "skein-row-glyph";
		glyph.textContent = "¶";
		glyph.setAttribute("aria-hidden", "true");
		const where = view.heading
			? `${view.noteTitle} · ${view.heading}`
			: `${view.noteTitle} · 文档开头`;
		element.append(glyph, this.rowMain(view.text, where, ""));
		if (stowed) {
			const badge = document.createElement("span");
			badge.className = "skein-row-badge";
			badge.textContent = "收纳槽";
			element.append(badge);
		}
		this.appendRowAction(element, node, stowed);
		if (ref) this.rowOpenOnKey(element, ref.id);
	}
	
	private rowMain(title: string, path: string, excerpt: string): HTMLElement {
		const main = document.createElement("span");
		main.className = "skein-row-main";
		const heading = document.createElement("span");
		heading.className = "skein-row-title";
		heading.textContent = title;
		const sub = document.createElement("span");
		sub.className = "skein-row-sub";
		const file = document.createElement("span");
		file.className = "skein-row-path";
		file.textContent = path;
		sub.append(file);
		if (excerpt) {
			const rest = document.createElement("span");
			rest.className = "skein-row-excerpt";
			rest.textContent = excerpt;
			sub.append(rest);
		}
		main.append(heading, sub);
		return main;
	}
	
	private renderBlockShortcut(node: Node, ctx: RenderContext): void {
		const element = ctx.element;
		element.replaceChildren();
		element.classList.add("skein-shortcut", "skein-block-shortcut");
		const ref =
			isEntityRef(node.ref) && node.ref.type === "block" ? node.ref : undefined;
		const locator = asLocator(ref?.locator);
		const view = ref && locator ? this.blockView(ref.id, locator) : null;
		const dot = document.createElement("span");
		dot.className = "skein-shortcut-dot";
		const label = document.createElement("span");
		label.className = "skein-shortcut-label";
		if (!view || view.missing) {
			element.classList.add("skein-card-missing");
			label.textContent = view ? "块定位失效" : "来源笔记缺失";
		} else {
			label.textContent = snippet(view.text, 40);
		}
		element.append(dot, label);
	}

	private renderBlock(node: Node, ctx: RenderContext): void {
		const element = ctx.element;
		element.replaceChildren();
		element.classList.add("skein-block-card");
		const ref =
			isEntityRef(node.ref) && node.ref.type === "block" ? node.ref : undefined;
		const locator = asLocator(ref?.locator);
		const view = ref && locator ? this.blockView(ref.id, locator) : null;
		if (!view) {
			element.classList.add("skein-block-missing");
			element.append(this.cardLine("skein-block-text", "来源笔记缺失"));
			return;
		}
		if (view.missing) {
			element.classList.add("skein-block-missing");
			element.append(
				this.cardLine("skein-block-text", "块定位失效（内容已改）"),
			);
			element.append(
				this.cardLine(
					"skein-block-source",
					`${view.noteTitle} · ${view.notePath}`,
				),
			);
			return;
		}
		element.append(this.cardLine("skein-block-text", snippet(view.text)));
		const where = view.heading
			? `${view.noteTitle} · ${view.heading}`
			: `${view.noteTitle} · 文档开头`;
		element.append(this.cardLine("skein-block-source", where));
	}

	private renderShortcut(node: Node, ctx: RenderContext): void {
		const element = ctx.element;
		element.replaceChildren();
		element.classList.add("skein-shortcut");
		const ref = isEntityRef(node.ref) ? node.ref : undefined;
		const note = ref?.type === "note" ? this.notes.get(ref.id) : undefined;
		const dot = document.createElement("span");
		dot.className = "skein-shortcut-dot";
		const label = document.createElement("span");
		label.className = "skein-shortcut-label";
		if (!note || note.missing) {
			element.classList.add("skein-card-missing");
			label.textContent = note?.path ? `缺失：${note.path}` : "文件缺失";
		} else {
			label.textContent = note.title;
			element.dataset.noteId = note.id;
		}
		element.append(dot, label);
	}

	private renderCard(node: Node, ctx: RenderContext): void {
		const element = ctx.element;
		element.replaceChildren();
		element.classList.remove(
			"skein-card-missing",
			"skein-note-form-card",
			"skein-note-form-compact",
			"skein-note-form-preview",
			"skein-note-form-cover",
		);
		element.classList.add("skein-card");
		element.dataset.note = "";

		const ref = isEntityRef(node.ref) ? node.ref : undefined;
		if (!ref || ref.type !== "note") {
			element.dataset.form = "card";
			element.classList.add("skein-card-missing");
			element.append(this.cardLine("skein-card-title", "无法解析的笔记引用"));
			return;
		}
		element.dataset.noteId = ref.id;
		const note = this.notes.get(ref.id);
		if (!note || note.missing) {
			element.dataset.form = "card";
			element.classList.add("skein-card-missing");
			element.append(this.cardLine("skein-card-title", "文件缺失"));
			element.append(
				this.cardLine(
					"skein-card-excerpt",
					"恢复文件后刷新，或手动重绑 UUID 与路径。",
				),
			);
			if (note?.path)
				element.append(this.cardLine("skein-card-path", note.path));
			return;
		}

		const form = noteFormOf(node);
		element.dataset.form = form;
		element.classList.add(`skein-note-form-${form}`);

		if (form === "node") {
			const size = this.sizeForForm(node);
			element.classList.toggle("skein-card-node-round", size.w === size.h);
			element.append(this.cardLine("skein-card-title", note.title));
			this.appendDeleteButton(element, note, true);
			this.appendPort(element, node);
			this.appendFormButton(element, node, form);
			return;
		}

		if (form === "compact") {
			element.append(this.cardLine("skein-card-title", note.title));
			this.appendDeleteButton(element, note, true);
			this.appendPort(element, node);
			this.appendFormButton(element, node, form);
			return;
		}

		if (form === "sticky") {
			element.append(this.cardLine("skein-card-title", note.title));
			const body = document.createElement("div");
			body.className = "skein-card-preview-body skein-card-sticky-body";
			body.textContent = plainPreview(note.source, note.title, 600) || "空便签";
			element.append(body);
			const foot = document.createElement("div");
			foot.className = "skein-card-foot";
			foot.append(this.cardLine("skein-card-path", note.path));
			this.appendDeleteButton(foot, note);
			element.append(foot);
			this.appendPort(element, node);
			this.appendFormButton(element, node, form);
			return;
		}

		if (form === "folder") {
			element.append(this.cardLine("skein-card-title", note.title));
			if (note.excerpt)
				element.append(this.cardLine("skein-card-excerpt", note.excerpt));
			const foot = document.createElement("div");
			foot.className = "skein-card-foot";
			foot.append(this.cardLine("skein-card-path", note.path));
			this.appendDeleteButton(foot, note);
			element.append(foot);
			this.appendPort(element, node);
			this.appendFormButton(element, node, form);
			return;
		}

		if (form === "preview") {
			element.append(this.cardLine("skein-card-title", note.title));
			const body = document.createElement("div");
			body.className = "skein-card-preview-body";
			body.textContent = plainPreview(note.source, note.title) || "空笔记";
			element.append(body);
			const foot = document.createElement("div");
			foot.className = "skein-card-foot";
			foot.append(this.cardLine("skein-card-path", note.path));
			this.appendDeleteButton(foot, note);
			element.append(foot);
			this.appendPort(element, node);
			this.appendFormButton(element, node, form);
			return;
		}

		if (form === "cover") {
			const cover = document.createElement("div");
			cover.className = "skein-card-cover";
			const src = firstImageSource(note.source);
			if (src) {
				const img = document.createElement("img");
				img.alt = "";
				img.loading = "lazy";
				if (/^(https?:)?\/\//i.test(src)) {
					img.src = src;
				} else {
					void this.assets.url(src).then((url) => {
						if (url && element.isConnected) img.src = url;
					}).catch(() => undefined);
				}
				cover.append(img);
			}
			const shade = document.createElement("div");
			shade.className = "skein-card-cover-shade";
			cover.append(shade);
			element.append(cover);
			const body = document.createElement("div");
			body.className = "skein-card-cover-body";
			body.append(this.cardLine("skein-card-title", note.title));
			body.append(this.cardLine("skein-card-path", note.path));
			element.append(body);
			this.appendDeleteButton(element, note, true);
			this.appendPort(element, node);
			this.appendFormButton(element, node, form);
			return;
		}

		element.append(this.cardLine("skein-card-title", note.title));
		if (note.excerpt)
			element.append(this.cardLine("skein-card-excerpt", note.excerpt));
		const foot = document.createElement("div");
		foot.className = "skein-card-foot";
		foot.append(this.cardLine("skein-card-path", note.path));
		this.appendDeleteButton(foot, note);
		element.append(foot);
		this.appendPort(element, node);
		this.appendFormButton(element, node, form);
	}

	private appendDeleteButton(
		container: HTMLElement,
		note: NoteState,
		floating = false,
	): void {
		const button = document.createElement("button");
		button.type = "button";
		button.className = `skein-card-delete${floating ? " is-floating" : ""}`;
		button.textContent = "✕";
		button.title = "删除笔记";
		button.setAttribute("aria-label", `删除笔记：${note.title}`);
		button.addEventListener("pointerdown", (event) => {
			event.stopPropagation();
			event.preventDefault();
		});
		button.addEventListener("click", (event) => {
			event.stopPropagation();
			event.preventDefault();
			void this.ctx.commands.run({
				plugin: "text",
				name: "delete",
				args: { id: note.id },
			});
		});
		container.append(button);
	}

	private appendPort(element: HTMLElement, node: Node): void {
		const port = document.createElement("span");
		port.className = "skein-card-port";
		port.title = "拖出连线，建立概念连接";
		port.setAttribute("role", "button");
		port.setAttribute("aria-label", "拖出连线建立连接");
		port.tabIndex = 0;
		port.addEventListener("pointerdown", (event) => {
			event.stopPropagation();
			event.preventDefault();
			this.ui.beginConnectDrag(node.id, event);
		});
		port.addEventListener("click", (event) => event.stopPropagation());
		port.addEventListener("keydown", (event) => {
			if (event.key !== "Enter" && event.key !== " ") return;
			event.preventDefault();
			event.stopPropagation();
			this.ui.startConnect(node.id);
		});
		element.append(port);
	}

	private appendFormButton(
		element: HTMLElement,
		node: Node,
		form: NoteForm,
	): void {
		const index = NOTE_FORM_ORDER.indexOf(form);
		const next = NOTE_FORM_ORDER[(index + 1) % NOTE_FORM_ORDER.length] ?? "card";
		const button = document.createElement("button");
		button.type = "button";
		button.className = "skein-card-form";
		button.textContent = NOTE_FORM_GLYPHS[form];
		button.title = `切换形态：${NOTE_FORM_LABELS[form]} → ${NOTE_FORM_LABELS[next]}`;
		button.setAttribute("aria-label", button.title);
		button.addEventListener("pointerdown", (event) => {
			event.stopPropagation();
			event.preventDefault();
		});
		button.addEventListener("click", (event) => {
			event.stopPropagation();
			event.preventDefault();
			void this.ctx.commands.run({
				plugin: "text",
				name: "form",
				args: { id: node.id, form: next },
			});
		});
		element.append(button);
	}

	private cardLine(className: string, text: string): HTMLElement {
		const line = document.createElement("div");
		line.className = className;
		line.textContent = text;
		return line;
	}

	private sizeForForm(node: Node): { w: number; h: number } {
		const form = noteFormOf(node);
		if (form !== "node") return { ...NOTE_FORM_SIZES[form] };
		const ref = isEntityRef(node.ref) ? node.ref : undefined;
		const title = ref ? (this.notes.get(ref.id)?.title ?? "") : "";
		return conceptNodeSize(title);
	}

	private async setNoteForm(id: string, form: NoteForm): Promise<void> {
		const doc = this.workspace.doc();
		const node =
			doc.nodes[id] ??
			Object.values(doc.nodes).find((candidate) => {
				if (candidate.type !== "note" || !isEntityRef(candidate.ref)) return false;
				return candidate.ref.id === id;
			});
		if (!node || node.type !== "note") throw new Error(`笔记节点不存在：${id}`);
		const size = this.sizeForForm({ ...node, state: { ...(node.state ?? {}), card: { form } } });
		await this.workspace.apply({
			op: "setState",
			id: node.id,
			role: "card",
			patch: { form },
		});
		if (node.placement) {
			await this.workspace.apply({
				op: "setPlacement",
				id: node.id,
				box: { w: size.w, h: size.h },
			});
		}
	}

	private async deleteNote(id: EntityId): Promise<void> {
		const note = this.notes.get(id);
		const path = note?.path ?? this.ids.notes[id]?.path;
		if (!path) throw new Error(`笔记不存在：${id}`);
		this.deleting.add(id);
		try {
			const file = await this.storage.read(path).catch(() => null);
			if (file) await this.storage.delete(path);

			this.byPath.delete(path);
			this.notes.delete(id);
			this.ids = withoutId(this.ids, id);
			this.idsDirty = true;
			await this.saveIds();

			// 画布上的卡片、toolbar 快捷方式、editor 视图、block 引用一起消失。
			const doc = this.workspace.doc();
			const references = Object.values(doc.nodes).filter((node) => {
				const ref = node.ref;
				return (
					ref !== undefined &&
					typeof ref === "object" &&
					"id" in ref &&
					ref.id === id &&
					(ref.type === "note" || ref.type === "block")
				);
			});
			for (const node of references) {
				try {
					await this.workspace.apply({ op: "remove", id: node.id });
				} catch (error) {
					this.ctx.logger.warn(`删除笔记时移除节点失败：${node.id}`, error);
				}
			}

			const versions = await this.history.list(id).catch(() => []);
			await Promise.all(
				versions.map((version) =>
					this.storage.delete(version.path).catch(() => undefined),
				),
			);
			await this.drafts.clear(id);
			if (this.calloutFolds?.[id]) {
				const next = { ...this.calloutFolds };
				delete next[id];
				this.calloutFolds = next;
				await this.meta
					.set("editor.callout.folds", next)
					.catch(() => undefined);
			}

			await this.index.delete([id]).catch(() => undefined);
			await this.refreshIndex();
			this.ui.invalidate();
			this.screen.toast(`已删除 ${note?.title || path}`);
		} finally {
			this.deleting.delete(id);
		}
	}

	private confirmDelete(id: EntityId): void {
		const note = this.notes.get(id);
		const path = note?.path ?? this.ids.notes[id]?.path;
		if (!path) {
			this.screen.toast("笔记不存在");
			return;
		}
		const overlay = this.screen.overlay({
			label: "删除笔记",
			className: "skein-confirm-backdrop",
			closeOnBackdrop: true,
		});
		const panel = document.createElement("div");
		panel.className = "skein-confirm";
		panel.setAttribute("role", "alertdialog");
		const title = document.createElement("h2");
		title.className = "skein-confirm-title";
		title.textContent = "删除笔记？";
		const description = document.createElement("p");
		description.className = "skein-confirm-desc";
		description.textContent =
			"会删除源文件、历史快照，以及画布上引用它的卡片、视图和块。此操作不能撤销。";
		const pathLine = document.createElement("p");
		pathLine.className = "skein-confirm-desc";
		const pathCode = document.createElement("span");
		pathCode.className = "skein-confirm-path";
		pathCode.textContent = path;
		pathLine.append(pathCode);
		const actions = document.createElement("div");
		actions.className = "skein-confirm-actions";
		const cancel = document.createElement("button");
		cancel.type = "button";
		cancel.className = "skein-confirm-cancel";
		cancel.textContent = "取消";
		cancel.addEventListener("click", () => overlay.close());
		const remove = document.createElement("button");
		remove.type = "button";
		remove.className = "skein-confirm-delete";
		remove.textContent = "删除";
		remove.addEventListener("click", () => {
			overlay.close();
			void this.ctx.commands
				.run({
					plugin: "text",
					name: "delete",
					args: { id, confirm: true },
				})
				.catch((error: unknown) => {
					this.ctx.logger.error("删除笔记失败", error);
					this.screen.toast("删除失败，请看控制台");
				});
		});
		actions.append(cancel, remove);
		panel.append(title, description, pathLine, actions);
		overlay.element.append(panel);
	}

	private registerCommands(): void {
		this.disposers.push(
			this.ctx.commands.register(
				{ plugin: "text", name: "create" },
				async (args) => {
					await this.createNote(args);
				},
				{
					label: "新建笔记",
					icon: "＋",
					placement: "topbar",
					order: 10,
					description: "新建笔记（会写 notes/*.md）",
				},
			),
		);
		this.disposers.push(
			this.ctx.commands.register(
				{ plugin: "text", name: "place" },
				async (args) => {
					const id = asString(asRecord(args).id);
					if (!id) throw new Error("note.place 需要 { id }");
					await this.placeNote(id);
				},
			),
		);
		this.disposers.push(
			this.ctx.commands.register({ plugin: "text", name: "form" }, async (args) => {
				const record = asRecord(args);
				const id = asString(record.id);
				const form = asString(record.form);
				if (!id || !form) throw new Error("note.form 需要 { id, form }");
				if (!NOTE_FORM_ORDER.includes(form as NoteForm)) {
					throw new Error(`未知形态：${form}`);
				}
				await this.setNoteForm(id, form as NoteForm);
			}),
		);
		this.disposers.push(
			this.ctx.commands.register({ plugin: "text", name: "delete" }, async (args) => {
				const record = asRecord(args);
				const id = asString(record.id);
				if (!id) throw new Error("note.delete 需要 { id }");
				if (record.confirm !== true) {
					this.confirmDelete(id);
					return;
				}
				await this.deleteNote(id);
			}),
		);
		this.disposers.push(
			this.ctx.commands.register(
				{ plugin: "text", name: "rename" },
				async (args) => {
					const record = asRecord(args);
					const id = asString(record.id);
					const to = asString(record.to);
					if (!id || !to) throw new Error("note.rename 需要 { id, to }");
					await this.renameNote(id, to);
				},
			),
		);
		this.disposers.push(
			this.ctx.commands.register(
				{ plugin: "text", name: "rebind" },
				async (args) => {
					const record = asRecord(args);
					const id = asString(record.id);
					const path = asString(record.path);
					if (!id || !path) throw new Error("note.rebind 需要 { id, path }");
					await this.rebindNote(id, path);
				},
			),
		);
		this.disposers.push(
			this.ctx.commands.register(
				{ plugin: "text", name: "save" },
				async (args) => {
					const record = asRecord(args);
					const id = asString(record.id);
					const text = record.text;
					const baseHash = asString(record.baseHash);
					if (!id || typeof text !== "string")
						throw new Error("note.save 需要 { id, text }");
					await this.saveNote(id, text, baseHash);
				},
			),
		);
		this.disposers.push(
			this.ctx.commands.register(
				{ plugin: "text", name: "block.place" },
				async (args) => {
					const record = asRecord(args);
					const id = asString(record.id);
					const locator = asLocator(record.locator);
					if (!id || !locator)
						throw new Error("block.place 需要 { id, locator }");
					await this.placeBlock(id, locator, asPoint(record));
				},
			),
		);
	}
}

export default TextService;

/** 按块末尾的 `^id` 或内部短哈希找 block。 */
function blockByRef(source: string, ref: string): ParsedBlock | null {
	const wanted = ref.toLowerCase();
	const blocks = parseBlocks(source);
	const byId = blocks.find((block) => block.id?.toLowerCase() === wanted);
	return (
		byId ??
		blocks.find((block) =>
			block.locator.hash.toLowerCase().startsWith(wanted),
		) ??
		null
	);
}

/** 取 heading 到下一个同级/更高级 heading 之间的正文。 */
function section(source: string, heading: string): string | null {
	const lines = source.split(/\r?\n/);
	const wanted = heading.trim().toLowerCase();
	let start = -1;
	let level = 0;
	for (let i = 0; i < lines.length; i += 1) {
		const match = /^(#{1,6})\s+(.*)$/.exec(lines[i] ?? "");
		if (!match) continue;
		if (start < 0 && (match[2] ?? "").trim().toLowerCase() === wanted) {
			start = i;
			level = match[1]?.length ?? 1;
			continue;
		}
		if (start >= 0 && (match[1]?.length ?? 0) <= level)
			return lines.slice(start, i).join("\n");
	}
	return start >= 0 ? lines.slice(start).join("\n") : null;
}

/** 卡片预览形态：把 markdown 压成可读纯文本，不引入第二套渲染树。 */
function plainPreview(source: string, title = "", maxChars = 900): string {
	const withoutFrontmatter = source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
	const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const withoutTitle = title
		? withoutFrontmatter.replace(new RegExp(`^\\s*#\\s+${escaped}\\s*\\r?\\n+`, "i"), "")
		: withoutFrontmatter;
	return withoutTitle
		.replace(/^```[^\n]*\n/gm, "")
		.replace(/^~~~[^\n]*\n/gm, "")
		.replace(/```|~~~/g, "")
		.replace(/^#{1,6}\s+/gm, "")
		.replace(/^\s*>\s?/gm, "")
		.replace(/^\s*\[![^\]]+\][+-]?\s*/gm, "")
		.replace(/^\s*[-*+]\s+/gm, "")
		.replace(/^\s*\d+[.)]\s+/gm, "")
		.replace(/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/gm, "")
		.replace(/^\s*\|(.*)\|\s*$/gm, (_match, row: string) =>
			row
				.split("|")
				.map((cell) => cell.trim())
				.filter(Boolean)
				.join(" · "),
		)
		.replace(/^\s*\[([ xX])\]\s+/gm, (_match, mark: string) =>
			mark === " " ? "☐ " : "☑ ",
		)
		.replace(/!\[\[[^\]]+\]\]/g, "[嵌入]")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, "[图片]")
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.replace(/\[\[([^\]]+)\]\]/g, "$1")
		.replace(/\[\^[^\]]+\]/g, "")
		.replace(/[*_~`]{1,3}/g, "")
		.replace(/[ \t]+\n/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim()
		.slice(0, maxChars);
}

/** 封面形态：取正文里第一张图片 / 嵌入图片。 */
function firstImageSource(source: string): string | null {
	const markdown = /!\[[^\]]*\]\(([^)\s]+)\)/.exec(source);
	if (markdown?.[1]) return markdown[1];
	const embed = /!\[\[([^\]|]+\.(?:png|jpe?g|gif|webp|svg|avif))(?:\|[^\]]*)?\]\]/i.exec(source);
	return embed?.[1] ?? null;
}
