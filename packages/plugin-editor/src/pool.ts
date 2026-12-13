import type { NoteHost } from "@skein/plugin-text";
import type { Node, Screen } from "@skein/protocol";
import type { Context } from "cordis";
import type { EditSession } from "./session.js";
import type { ViewHandle, ViewRegistry } from "./views.js";
import { noteIdOf } from "./state.js";
import type { EditorView } from "./view.js";

interface ViewPoolOptions {
	ctx: Context;
	text: NoteHost;
	screen: Screen;
	registry: ViewRegistry;
	onClose(editorId: string): void;
}

type DirtyListener = (dirty: boolean) => void;

/**
 * editor 节点 → EditorView 实例。
 *
 * 视图实例跟节点 id 绑定，不跟容器绑定：从 desk 拆到浮窗、从浮窗收回 desk 时，
 * 只移动同一个 DOM 元素，undo 栈、光标、未保存 buffer 都不重建。
 */
export class ViewPool {
	private modulePromise: Promise<typeof import("./view.js")> | null = null;
	private readonly views = new Map<string, ViewHandle>();
	private readonly pending = new Map<string, Promise<ViewHandle | null>>();
	private readonly sessions = new Map<string, EditSession>();
	private sessionModule: Promise<typeof import("./session.js")> | null = null;
	private readonly editorNotes = new Map<string, string>();
	private readonly listeners = new Map<string, Set<DirtyListener>>();

	constructor(private readonly options: ViewPoolOptions) {}

	async get(node: Node): Promise<ViewHandle | null> {
		const existing = this.views.get(node.id);
		if (existing) return existing;
		const pending = this.pending.get(node.id);
		if (pending) return pending;
		const noteId = noteIdOf(node);
		const definition = this.options.registry.get(node.type);
		if (!noteId && !definition) return null;
		const loading = (async (): Promise<ViewHandle | null> => {
			try {
				if (!noteId) {
					const handle = await definition?.create({
						ctx: this.options.ctx,
						text: this.options.text,
						screen: this.options.screen,
						node,
						noteId: null,
					});
					if (!handle) return null;
					this.views.set(node.id, handle);
					return handle;
				}
				let session = this.sessions.get(noteId);
				if (!session) {
					this.sessionModule ??= import("./session.js");
					const { EditSession } = await this.sessionModule;
					session = new EditSession(
						this.options.ctx,
						this.options.text,
						this.options.screen,
						noteId,
					);
					this.sessions.set(noteId, session);
					await session.ready();
					session.subscribe((event) => {
						if (event.type === "status") this.notifyDirty(noteId, event.status.dirty);
					});
				}
				this.modulePromise ??= import("./view.js");
				const { EditorView } = await this.modulePromise;
				const view = new EditorView({
					ctx: this.options.ctx,
					text: this.options.text,
					screen: this.options.screen,
					noteId,
					editorId: node.id,
					session,
					onClose: () => this.options.onClose(node.id),
				});
				this.views.set(node.id, view);
				this.editorNotes.set(node.id, noteId);
				await view.load();
				return view;
			} finally {
				this.pending.delete(node.id);
			}
		})();
		this.pending.set(node.id, loading);
		return loading;
	}

	has(id: string): boolean {
		return this.views.has(id) || this.pending.has(id);
	}

	noteTitle(noteId: string): string | undefined {
		return this.options.text.note(noteId)?.title;
	}

	title(id: string): string | undefined {
		return this.views.get(id)?.title;
	}

	element(id: string): HTMLElement | undefined {
		return this.views.get(id)?.element;
	}

	attach(id: string, parent: HTMLElement): void {
		const view = this.views.get(id);
		if (!view) return;
		if (view.element.parentElement !== parent) parent.append(view.element);
	}

	detach(id: string): void {
		this.views.get(id)?.element.remove();
	}

	focus(id: string): void {
		this.views.get(id)?.focus();
	}

	isDirty(id: string): boolean {
		const noteId = this.noteIdOfEditor(id);
		return noteId ? (this.sessions.get(noteId)?.dirty ?? false) : false;
	}

	subscribeDirty(id: string, listener: DirtyListener): () => void {
		const noteId = this.noteIdOfEditor(id);
		if (!noteId) return () => undefined;
		const key = `${noteId}:${id}`;
		const set = this.listeners.get(key) ?? new Set<DirtyListener>();
		set.add(listener);
		this.listeners.set(key, set);
		return () => {
			set.delete(listener);
			if (set.size === 0) this.listeners.delete(key);
		};
	}

	private notifyDirty(noteId: string, value: boolean): void {
		for (const [key, set] of this.listeners) {
			if (!key.startsWith(`${noteId}:`)) continue;
			for (const listener of set) listener(value);
		}
	}

	private noteIdOfEditor(id: string): string | undefined {
		return this.editorNotes.get(id);
	}

	async flush(id: string): Promise<boolean> {
		const view = this.views.get(id);
		if (!view) return true;
		return view.flush();
	}

	async flushAll(): Promise<void> {
		await Promise.all(
			[...this.views.values()].map((view) => view.flush().catch(() => false)),
		);
	}

	dispose(id: string): void {
		const view = this.views.get(id);
		const noteId = this.editorNotes.get(id);
		if (view) view.dispose();
		this.views.delete(id);
		this.editorNotes.delete(id);
		for (const key of [...this.listeners.keys()]) {
			if (key.startsWith(`${noteId}:`) || key.endsWith(`:${id}`)) this.listeners.delete(key);
		}
		if (!noteId) return;
		const stillUsed = [...this.editorNotes.values()].includes(noteId);
		if (stillUsed) return;
		const session = this.sessions.get(noteId);
		this.sessions.delete(noteId);
		session?.dispose();
	}

	disposeAll(): void {
		for (const id of [...this.views.keys()]) this.dispose(id);
	}

	ids(): string[] {
		return [...this.views.keys()];
	}
}
