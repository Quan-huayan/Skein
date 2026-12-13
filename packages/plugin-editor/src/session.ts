import { redo, undo } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { openSearchPanel } from "@codemirror/search";
import { EditorState, Prec, Transaction } from "@codemirror/state";
import {
	EditorView as CodeMirror,
	keymap,
	type ViewUpdate,
} from "@codemirror/view";
import type { Draft, NoteHost } from "@skein/plugin-text";
import type { EntityId, Hash, Screen, StorageEvent } from "@skein/protocol";
import { basicSetup } from "codemirror";
import type { Context } from "cordis";
import { livePreview } from "./live-preview.js";

export type EditorMode = "edit" | "split" | "preview";

export interface SessionStatus {
	text: string;
	dirty: boolean;
	error: boolean;
}

export interface SessionView {
	readonly cm: CodeMirror | null;
	adopt(state: EditorState): void;
	status(next: SessionStatus): void;
	saved(): void;
}

export type SessionEvent =
	| { type: "status"; status: SessionStatus }
	| { type: "saved" }
	| { type: "change" };

const decoder = new TextDecoder();

/**
 * 同一篇 note 的共享编辑会话。
 *
 * 多个 EditorView 订阅同一个 EditorState：任意一个视图输入，会话把新 state
 * 推给其余视图；保存、dirty、草稿、历史都只有一份。视图只负责 DOM / 模式 / 预览。
 */
export class EditSession {
	state: EditorState | null = null;
	baseHash: Hash | null = null;
	dirty = false;
	deleted = false;
	conflict = false;
	readonly noteId: EntityId;

	private readonly views = new Set<SessionView>();
	private readonly modeHandlers = new Map<CodeMirror, () => void>();
	private readonly listeners = new Set<(event: SessionEvent) => void>();
	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	private draftTimer: ReturnType<typeof setTimeout> | null = null;
	private draftInterval: ReturnType<typeof setInterval> | null = null;
	private autosave = true;
	private syncing = false;
	private stopped = false;
	private pendingDraft: Draft | null = null;
	private readonly unwatch: () => void;

	constructor(
		private readonly ctx: Context,
		private readonly text: NoteHost,
		private readonly screen: Screen,
		noteId: EntityId,
	) {
		this.noteId = noteId;
		this.unwatch = ctx.on("storage/change", (event) => {
			void this.onStorage(event);
		});
	}

	async ready(): Promise<void> {
		const note = this.text.note(this.noteId);
		if (!note) throw new Error(`未知笔记：${this.noteId}`);
		if (note.missing) {
			this.deleted = true;
			this.emitStatus("文件缺失", false, true);
		}
		const stored = await this.text.readNote(this.noteId);
		this.baseHash = stored?.hash ?? null;
		this.state = this.createState(stored?.source ?? note.source);
		this.autosave = (await this.ctx.settings.get<boolean>("editor.autosave")) ?? true;
		this.pendingDraft = await this.text.drafts.load(this.noteId);
		if (this.pendingDraft?.source === this.state.doc.toString()) {
			await this.text.drafts.clear(this.noteId);
			this.pendingDraft = null;
		}
		this.draftInterval = setInterval(() => {
			void this.saveDraft();
		}, 5000);
	}

	private createState(source: string): EditorState {
		return EditorState.create({
			doc: source,
			extensions: [
				basicSetup,
				markdown(),
				CodeMirror.lineWrapping,
				CodeMirror.contentAttributes.of({ "aria-label": "笔记正文" }),
				CodeMirror.theme(
					{
						"&": {
							height: "100%",
							fontSize: "var(--skein-text-size, 16px)",
							background: "transparent",
							color: "var(--skein-text, #dcddde)",
						},
						"&.cm-focused": { outline: "none" },
					},
					{ dark: true },
				),
				Prec.highest(
					keymap.of([
						{
							key: "Mod-s",
							run: () => {
								void this.save(true);
								return true;
							},
						},
						{
							key: "Mod-Shift-p",
							run: (view) => {
								this.modeHandlers.get(view)?.();
								return true;
							},
						},
						{
							key: "Mod-Enter",
							run: (view) => {
								this.toggleTaskAtCursor(view);
								return true;
							},
						},
						{ key: "Tab", run: (view) => this.moveTableCell(view, 1) },
						{ key: "Shift-Tab", run: (view) => this.moveTableCell(view, -1) },
						{
							key: "Mod-z",
							run: (view) => undo(view),
						},
						{
							key: "Mod-Shift-z",
							run: (view) => redo(view),
						},
						{
							key: "Mod-f",
							run: (view) => {
								openSearchPanel(view);
								return true;
							},
						},
					]),
				),
				CodeMirror.domEventHandlers({
					paste: (event, view) => this.onPaste(event, view),
					drop: (event, view) => this.onDrop(event, view),
				}),
				livePreview(this.text.assets, {
					toggleTask: (line, checked) => this.toggleTask(line, checked),
					openWikilink: (target) => {
						const id = this.text.resolveLink(target);
						if (!id) {
							this.screen.toast(`找不到笔记：${target}`);
							return;
						}
						void this.ctx.commands.run({
							plugin: "text",
							name: "open",
							args: { id },
						});
					},
					embed: (target, depth) =>
						Promise.resolve(this.text.embedHtml(target, depth)),
					calloutFolded: (key) =>
						this.text.calloutFolded(this.noteId, key),
					toggleCallout: (key, folded) => {
						void this.text.setCalloutFolded(this.noteId, key, folded);
					},
				}),
				CodeMirror.updateListener.of((update) => this.onUpdate(update)),
			],
		});
	}

	attach(view: SessionView): void {
		this.views.add(view);
		if (this.state) view.adopt(this.state);
	}

	detach(view: SessionView): void {
		this.views.delete(view);
		if (view.cm) this.modeHandlers.delete(view.cm);
	}

	bindMode(cm: CodeMirror, handler: () => void): void {
		this.modeHandlers.set(cm, handler);
	}

	get viewCount(): number {
		return this.views.size;
	}

	subscribe(listener: (event: SessionEvent) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private emit(event: SessionEvent): void {
		for (const listener of this.listeners) listener(event);
	}

	private emitStatus(text: string, dirty = false, error = false): void {
		this.emit({ type: "status", status: { text, dirty, error } });
	}

	private onUpdate(update: ViewUpdate): void {
		if (this.stopped || this.syncing || !update.docChanged) return;
		this.state = update.state;
		this.dirty = true;
		this.emitStatus("未保存", true);
		this.syncing = true;
		try {
			for (const view of this.views) {
				if (view.cm !== update.view) view.adopt(update.state);
			}
		} finally {
			this.syncing = false;
		}
		this.emit({ type: "change" });
		this.scheduleAutosave();
		this.scheduleDraft();
	}

	adoptAll(origin?: CodeMirror): void {
		if (!this.state) return;
		this.syncing = true;
		try {
			for (const view of this.views) {
				if (view.cm !== origin) view.adopt(this.state);
			}
		} finally {
			this.syncing = false;
		}
	}

	replaceAll(source: string): void {
		if (!this.state) return;
		const next = this.state.update({
			changes: { from: 0, to: this.state.doc.length, insert: source },
		});
		this.state = next.state;
		this.dirty = true;
		this.adoptAll();
		this.emitStatus("未保存", true);
		this.scheduleAutosave();
		this.scheduleDraft();
	}

	async save(force = false): Promise<boolean> {
		if (!this.state) return false;
		if (this.deleted) {
			this.emitStatus("文件已删除，无法保存", true, true);
			return false;
		}
		if (this.conflict) {
			this.emitStatus("写入冲突：文件已被外部修改", true, true);
			return false;
		}
		if (!this.dirty && !force) return true;
		if (this.saveTimer !== null) {
			clearTimeout(this.saveTimer);
			this.saveTimer = null;
		}
		const source = this.state.doc.toString();
		try {
			const hash = await this.text.saveNote(
				this.noteId,
				source,
				this.baseHash ?? undefined,
				{ forceSnapshot: force, background: !force },
			);
			this.baseHash = hash;
			this.dirty = false;
			this.emitStatus("已保存", false, false);
			this.emit({ type: "saved" });
			await this.text.drafts.clear(this.noteId);
			return true;
		} catch (error) {
			if ((error as { code?: string }).code === "conflict") {
				this.conflict = true;
				this.emitStatus("写入冲突：文件已被外部修改", true, true);
			} else {
				this.emitStatus(
					error instanceof Error ? error.message : "保存失败",
					true,
					true,
				);
			}
			return false;
		}
	}

	async flush(): Promise<boolean> {
		return this.save(true);
	}

	private scheduleAutosave(): void {
		if (!this.autosave) return;
		if (this.saveTimer !== null) clearTimeout(this.saveTimer);
		this.saveTimer = setTimeout(() => {
			this.saveTimer = null;
			void this.save(false);
		}, 900);
	}

	private scheduleDraft(): void {
		if (this.draftTimer !== null) clearTimeout(this.draftTimer);
		this.draftTimer = setTimeout(() => {
			this.draftTimer = null;
			void this.saveDraft();
		}, 1200);
	}

	private async saveDraft(): Promise<void> {
		if (!this.state || !this.dirty) return;
		await this.text.drafts
			.save(this.noteId, {
				source: this.state.doc.toString(),
				baseHash: this.baseHash,
				at: Date.now(),
			})
			.catch(() => undefined);
	}

	claimDraft(): Draft | null {
		const draft = this.pendingDraft;
		this.pendingDraft = null;
		return draft;
	}

	private async onStorage(event: StorageEvent): Promise<void> {
		if (this.stopped) return;
		const note = this.text.note(this.noteId);
		if (!note) return;
		if (event.type === "delete" && event.path === note.path) {
			this.deleted = true;
			this.emitStatus("文件已被删除", false, true);
			return;
		}
		if (event.type === "rename") return;
		const path = event.path;
		if (!path || path !== note.path) return;
		const stored = await this.text.readNote(this.noteId);
		if (!stored || !this.state) return;
		if (stored.source === this.state.doc.toString()) {
			this.baseHash = stored.hash;
			return;
		}
		if (this.dirty) {
			this.emitStatus("外部已修改；保存会冲突", true, true);
			return;
		}
		const next = this.state.update({
			changes: {
				from: 0,
				to: this.state.doc.length,
				insert: stored.source,
			},
			annotations: Transaction.addToHistory.of(false),
		});
		this.state = next.state;
		this.baseHash = stored.hash;
		this.dirty = false;
		this.adoptAll();
		this.emitStatus("已同步外部改动", false, false);
	}

	private onPaste(event: ClipboardEvent, view: CodeMirror): boolean {
		const files = [...(event.clipboardData?.files ?? [])];
		if (files.length > 0) {
			event.preventDefault();
			void this.insertFiles(files, view);
			return true;
		}
		const plain = event.clipboardData?.getData("text/plain") ?? "";
		const table = tsvToTable(plain);
		if (!table) return false;
		event.preventDefault();
		const at = view.state.selection.main.head;
		view.dispatch({
			changes: { from: at, insert: table },
			selection: { anchor: at + table.length },
		});
		return true;
	}

	private onDrop(event: DragEvent, view: CodeMirror): boolean {
		const files = [...(event.dataTransfer?.files ?? [])];
		if (files.length === 0) return false;
		event.preventDefault();
		const point = view.posAtCoords({ x: event.clientX, y: event.clientY });
		void this.insertFiles(files, view, point ?? undefined);
		return true;
	}

	private async insertFiles(
		files: File[],
		view: CodeMirror,
		at?: number,
	): Promise<void> {
		const inserted: string[] = [];
		for (const file of files) {
			try {
				const image = file.type.startsWith("image/");
				inserted.push(
					await this.text.assets.saveAndLink(file, {
						name: file.name,
						image,
					}),
				);
			} catch (error) {
				this.ctx.logger.error("附件写入失败", error);
				this.screen.toast("附件写入失败");
			}
		}
		if (inserted.length === 0) return;
		const pos = at ?? view.state.selection.main.head;
		const text = inserted.join("\n");
		view.dispatch({
			changes: { from: pos, insert: text },
			selection: { anchor: pos + text.length },
		});
		this.screen.toast(
			inserted.length > 1 ? `已插入 ${inserted.length} 个附件` : "已插入附件",
		);
	}

	private moveTableCell(view: CodeMirror, direction: 1 | -1): boolean {
		const selection = view.state.selection.main;
		const line = view.state.doc.lineAt(selection.head);
		const pipes = [...line.text].flatMap((char, index) =>
			char === "|" ? [index] : [],
		);
		if (pipes.length < 2) return false;
		const offset = selection.head - line.from;
		if (direction > 0) {
			const next = pipes.find((index) => index > offset);
			if (next === undefined) return false;
			let target = next + 1;
			while (line.text[target] === " ") target += 1;
			view.dispatch({ selection: { anchor: line.from + target } });
		} else {
			const previous = [...pipes].reverse().find((index) => index < offset - 1);
			if (previous === undefined) return false;
			let target = previous + 1;
			while (line.text[target] === " ") target += 1;
			view.dispatch({ selection: { anchor: line.from + target } });
		}
		return true;
	}

	private toggleTaskAtCursor(view: CodeMirror): void {
		const line = view.state.doc.lineAt(view.state.selection.main.head);
		const match = /^(\s*[-*+]\s+)\[([ xX])\]/.exec(line.text);
		if (!match) return;
		const checked = match[2] !== " ";
		this.toggleTask(line.number - 1, !checked);
	}

	toggleTask(lineNumber: number, checked: boolean): void {
		if (!this.state) return;
		const doc = this.state.doc;
		if (lineNumber < 0 || lineNumber >= doc.lines) return;
		const line = doc.line(lineNumber + 1);
		const match = /^(\s*[-*+]\s+)\[([ xX])\]/.exec(line.text);
		if (!match) return;
		const marker = line.from + (match[1]?.length ?? 0);
		const view = [...this.views].find((candidate) => candidate.cm)?.cm;
		if (!view) return;
		view.dispatch({
			changes: { from: marker + 1, to: marker + 2, insert: checked ? "x" : " " },
			selection: { anchor: marker + (checked ? 2 : 1) },
		});
	}

	dispose(): void {
		if (this.stopped) return;
		this.stopped = true;
		if (this.dirty) void this.saveDraft();
		if (this.saveTimer !== null) clearTimeout(this.saveTimer);
		if (this.draftTimer !== null) clearTimeout(this.draftTimer);
		if (this.draftInterval !== null) clearInterval(this.draftInterval);
		this.unwatch();
		this.views.clear();
		this.modeHandlers.clear();
		this.listeners.clear();
	}
}

/** 把 Excel / 表格软件复制出来的 TSV 变成 GFM 表。 */
function tsvToTable(text: string): string | null {
	const rows = text
		.replace(/\r/g, "")
		.split("\n")
		.filter((line) => line.trim() !== "")
		.map((line) => line.split("\t"));
	if (rows.length < 2 || rows.some((row) => row.length < 2)) return null;
	const width = Math.max(...rows.map((row) => row.length));
	const cell = (value: string | undefined): string =>
		(value ?? "").replace(/\|/g, "\\|").trim();
	const normalized = rows.map((row) =>
		Array.from({ length: width }, (_, index) => cell(row[index])),
	);
	const header = normalized[0] ?? [];
	const separator = Array.from({ length: width }, () => "---");
	return [
		`| ${header.join(" | ")} |`,
		`| ${separator.join(" | ")} |`,
		...normalized.slice(1).map((row) => `| ${row.join(" | ")} |`),
	].join("\n");
}

export { decoder };
