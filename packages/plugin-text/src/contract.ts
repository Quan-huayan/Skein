import type { EntityId, Hash } from "@skein/protocol";

/** 内容侧给视图侧的唯一契约；editor 只依赖这里，不 import TextService。 */
export interface NoteView {
	id: EntityId;
	path: string;
	title: string;
	excerpt: string;
	source: string;
	missing: boolean;
}

export interface StoredAsset {
	path: string;
	alt: string;
}

export interface NoteAssets {
	url(path: string): Promise<string | null>;
	save(file: Blob, name?: string): Promise<StoredAsset>;
	saveAndLink(
		file: Blob,
		options?: { name?: string; image?: boolean },
	): Promise<string>;
}

export interface Draft {
	source: string;
	baseHash: Hash | null;
	at: number;
}

export interface NoteDrafts {
	save(id: EntityId, draft: Draft): Promise<void>;
	load(id: EntityId): Promise<Draft | null>;
	clear(id: EntityId): Promise<void>;
}

export interface NoteHistoryVersion {
	path: string;
	at: number;
	size: number;
}

export interface NoteSaveOptions {
	forceSnapshot?: boolean;
	/** autosave 不重算索引 / 不重画画布。 */
	background?: boolean;
}

/**
 * `notes` 能力：md 内容、附件、历史、草稿、嵌入。
 *
 * 它不是 UI；desk / 浮窗 / editor 归 `@skein/plugin-editor`。
 */
export interface NoteHost {
	note(id: EntityId): NoteView | undefined;
	pathOf(id: EntityId): string | undefined;
	/** 以给定正文新建一篇笔记并放回画布；用于 PDF 文献页、模板和宏。 */
	create(options?: { title?: string; source?: string }): Promise<{ id: EntityId; path: string }>;
	/** 读当前磁盘内容 + hash；视图层不直接碰 vault fs。 */
	readNote(id: EntityId): Promise<{ source: string; hash: Hash } | null>;
	saveNote(
		id: EntityId,
		source: string,
		baseHash?: Hash,
		options?: NoteSaveOptions,
	): Promise<Hash>;
	resolveLink(target: string): EntityId | undefined;
	embedHtml(target: string, depth?: number): string | null;
	assets: NoteAssets;
	drafts: NoteDrafts;
	calloutFolded(noteId: EntityId, key: string): boolean | undefined;
	setCalloutFolded(
		noteId: EntityId,
		key: string,
		folded: boolean,
	): Promise<void>;
	historyVersions(id: EntityId): Promise<NoteHistoryVersion[]>;
	historyRead(path: string): Promise<string | null>;
	restoreHistory(id: EntityId, versionPath: string): Promise<string>;
}

declare module "cordis" {
	interface Context {
		notes: NoteHost;
	}
}
