import type { NoteHost } from "@skein/plugin-text";
import type { ViewRegistry } from "./views.js";
import type { EntityId, Node, Screen, ScreenMount, TabDrop } from "@skein/protocol";
import type { Context } from "cordis";
import { EditorDesk } from "./desk.js";
import { FloatSurface } from "./float.js";
import { ViewPool } from "./pool.js";
import {
	activeDesk,
	activeEditor,
	activeFloat,
	allViewNodes,
	containerForOpen,
	deskNode,
	deskNodeForContainer,
	deskNodeForEditor,
	deskNodes,
	dockOf,
	editorNodeFor,
	editorNodesFor,
	ensureDesk,
	floatNodes,
	paneNodesFor,
	isDesk,
	isFloating,
	noteIdOf,
	parentOf,
	placeEditor,
	setActiveDesk,
	setActiveEditor,
	setActiveFloat,
	DEFAULT_DOCK_SIZE,
	type DockEdge,
} from "./state.js";

interface ViewHostOptions {
	ctx: Context;
	text: NoteHost;
	screen: Screen;
	views: ViewRegistry;
}

const asRecord = (value: unknown): Record<string, unknown> =>
	typeof value === "object" && value !== null
		? (value as Record<string, unknown>)
		: {};

const asString = (value: unknown): string | undefined =>
	typeof value === "string" && value ? value : undefined;

const randomId = (): string => globalThis.crypto.randomUUID().slice(0, 8);

/**
 * screen 层的视图宿主。
 *
 * doc 里只有两种视图节点：`desk` 容器和 `editor` 视图。editor 可以在 desk 里当 tab，
 * 也可以直接挂 screenRoot 当浮窗；两者共用 ViewPool 里的同一个 EditorView。
 * 这样“分离 / 收回”只是换父节点，不是销毁重建。
 */
export class ViewHost {
	private readonly pool: ViewPool;
	private readonly desks = new Map<string, EditorDesk>();
	private readonly floats = new Map<string, FloatSurface>();
	private readonly activeEditors = new Map<string, string>();
	private readonly commandButtons = new Map<string, HTMLButtonElement>();
	private screenMount: ScreenMount | null = null;
	private readonly disposers: Array<() => void> = [];
	private activeId: string | null = null;
	private activeFloatId: string | null = null;
	private disposed = false;
	private chain: Promise<void> = Promise.resolve();

	constructor(private readonly options: ViewHostOptions) {
		this.pool = new ViewPool({
			ctx: options.ctx,
			text: options.text,
			screen: options.screen,
			registry: options.views,
			onClose: (id) => {
				void this.close(id);
			},
		});
		this.register();
		this.disposers.push(
			options.ctx.on("ui/mounted", () => {
				void this.sync();
			}),
			options.ctx.on("workspace/applied", () => {
				void this.sync();
			}),
			options.ctx.on("ui/unmounted", () => {
				this.screenMount?.dispose();
				this.screenMount = null;
			}),
			options.ctx.on("meta/changed", (event) => {
				if (event.key === "screen.activeDesk" || event.key === "screen.state")
					void this.sync();
			}),
		);
		void this.sync();
		let retries = 0;
		const waitForHost = () => {
			if (this.options.screen.host()) {
				void this.sync();
				return;
			}
			if (retries >= 120) return;
			retries += 1;
			const timer = setTimeout(waitForHost, 16);
			this.disposers.push(() => clearTimeout(timer));
		};
		if (!this.options.screen.host()) waitForHost();
	}

	private register(): void {
		const commands = this.options.ctx.commands;
		this.disposers.push(
			commands.register({ plugin: "text", name: "open" }, async (args) => {
				const record = asRecord(args);
				const id = asString(record.id);
				if (!id) throw new Error("note.open 需要 { id }");
				await this.open(id, asString(record.deskId), record.newView === true);
			}),
			commands.register({ plugin: "text", name: "split" }, async () => {
				await this.split();
			}),
			commands.register({ plugin: "text", name: "open-view" }, async (args) => {
				const record = asRecord(args);
				const type = asString(record.type);
				if (!type) throw new Error("text.open-view 需要 { type }");
				if (!this.options.views.get(type))
					throw new Error(`没有注册视图类型：${type}`);
				const desk = await ensureDesk(this.options.ctx.workspace);
				const target = asString(record.deskId) ?? desk.id;
				const node: Node = {
					id: `view-${randomId()}`,
					type,
					label: asString(record.label) ?? type,
				};
				const container = containerForOpen(
					this.options.ctx.workspace.doc(),
					target,
				);
				await this.options.ctx.workspace.apply({
					op: "place",
					node,
					parent: container,
				});
				await this.sync();
				await this.focusDesk(target, false);
				await this.desks.get(target)?.focusEditor(node.id);
			}),
			commands.register({ plugin: "text", name: "split-pane" }, async () => {
				await this.splitPane();
			}),
			commands.register({ plugin: "text", name: "move-editor" }, async (args) => {
				const record = asRecord(args);
				const id = asString(record.id);
				const parent = asString(record.parent);
				if (!id || !parent)
					throw new Error("text.move-editor 需要 { id, parent }");
				const index =
					typeof record.index === "number" ? record.index : undefined;
				await this.options.ctx.workspace.apply({
					op: "move",
					id,
					parent,
					...(index === undefined ? {} : { index }),
				});
				await this.sync();
				await this.focusDesk(parent, false);
			}),
			commands.register({ plugin: "text", name: "detach" }, async (args) => {
				const id = asString(asRecord(args).id);
				await this.detach(id);
			}),
			commands.register(
				{ plugin: "text", name: "close-editor" },
				async (args) => {
					const record = asRecord(args);
					const nodeId = asString(record.id);
					const noteId = asString(record.noteId);
					const target =
						nodeId ??
						(noteId
							? editorNodeFor(this.options.ctx.workspace.doc(), noteId)?.id
							: undefined) ??
						this.activeFloatId ??
						this.activeEditorId();
					if (target) await this.close(target);
				},
			),
			commands.register(
				{ plugin: "text", name: "focus-editor" },
				async (args) => {
					const id = asString(asRecord(args).id);
					if (!id) return;
					const doc = this.options.ctx.workspace.doc();
					if (!doc.nodes[id]) return;
					if (isFloating(doc, id)) {
						await this.focusFloat(id);
						return;
					}
					const owner = deskNodeForEditor(doc, id);
					if (!owner) return;
					await this.focusDesk(owner.id);
					await this.desks.get(owner.id)?.focusEditor(id);
					await this.sync();
				},
			),
			commands.register(
				{ plugin: "text", name: "focus-desk" },
				async (args) => {
					const id = asString(asRecord(args).id);
					if (id) await this.focusDesk(id);
				},
			),
			commands.register({ plugin: "text", name: "duplicate" }, async (args) => {
				const record = asRecord(args);
				const id = asString(record.id) ?? this.activeEditorId();
				if (!id) return;
				const doc = this.options.ctx.workspace.doc();
				const source = doc.nodes[id];
				if (!source || source.type !== "editor") return;
				const container = parentOf(doc, id)?.id;
				if (!container) return;
				const noteId = noteIdOf(source);
				const node = noteId
					? await placeEditor(this.options.ctx.workspace, container, noteId)
					: await (async () => {
							const copy: Node = { ...source, id: `editor-${randomId()}` };
							await this.options.ctx.workspace.apply({
								op: "place",
								node: copy,
								parent: container,
							});
							return copy;
						})();
				await setActiveEditor(this.options.ctx.meta, container, node.id);
				await this.sync();
				if (this.desks.has(container)) {
					await this.focusDesk(container);
					await this.desks.get(container)?.focusEditor(node.id);
				} else {
					await this.focusFloat(node.id);
				}
			}),
			commands.register({ plugin: "text", name: "dock" }, async (args) => {
				const record = asRecord(args);
				const edge = asString(record.edge);
				if (edge !== "left" && edge !== "right" && edge !== "bottom")
					throw new Error("text.dock 需要 edge: left | right | bottom");
				const id = asString(record.id) ?? this.activeEditorId();
				if (id) await this.dockEditor(id, edge);
			}),
		);
	}

	private activeEditorId(): string | undefined {
		if (this.activeFloatId) return this.activeFloatId;
		if (!this.activeId) return undefined;
		return this.desks.get(this.activeId)?.activeEditor();
	}

	private sync(): Promise<void> {
		this.chain = this.chain
			.then(() => this.syncNow())
			.catch((error: unknown) => {
				this.options.ctx.logger.error("view host sync 失败", error);
			});
		return this.chain;
	}

	private async syncNow(): Promise<void> {
		let doc = this.options.ctx.workspace.doc();
		const toolbar = Object.values(doc.nodes).find((node) => node.type === "toolbar");
		if (toolbar) {
			for (const childId of [...(toolbar.children ?? [])]) {
				const child = doc.nodes[childId];
				if (!child || child.type === "command" || child.type === "note") continue;
				await this.options.ctx.workspace.apply({
					op: "move",
					id: childId,
					parent: doc.root,
					placement: { x: 120, y: 140, w: 190, h: 64 },
				});
				doc = this.options.ctx.workspace.doc();
			}
		}
		const desks = deskNodes(doc);
		const floats = floatNodes(doc);
		const editors = allViewNodes(doc);
		const editorIds = new Set(editors.map((node) => node.id));

		for (const node of editors) await this.pool.get(node);
		for (const id of this.pool.ids()) {
			if (!editorIds.has(id)) this.pool.dispose(id);
		}
		this.activeEditors.clear();
		for (const desk of desks) {
			const active = await activeEditor(this.options.ctx.meta, desk.id);
			if (active) this.activeEditors.set(desk.id, active);
			for (const split of (desk.children ?? [])
				.map((id) => doc.nodes[id])
				.filter((node): node is Node => node?.type === "split")) {
				for (const pane of paneNodesFor(doc, split.id)) {
					const active = await activeEditor(this.options.ctx.meta, pane.id);
					if (active) this.activeEditors.set(pane.id, active);
				}
			}
		}

		const deskIds = new Set(desks.map((node) => node.id));
		for (const [id, surface] of this.desks) {
			if (deskIds.has(id)) continue;
			await surface.dispose();
			this.desks.delete(id);
		}
		for (const desk of desks) {
			if (this.desks.has(desk.id)) continue;
			const surface = new EditorDesk({
				ctx: this.options.ctx,
				screen: this.options.screen,
				pool: this.pool,
				deskId: desk.id,
				onFocusDesk: (id) => {
					void this.focusDesk(id, false);
				},
				onCloseEditor: (id) => {
					void this.close(id);
				},
				onMoveEditor: (id, point, targetDeskId, index) => {
					void this.moveEditor(id, point, targetDeskId, index);
				},
				showEmpty: () => this.desks.size > 1,
				onDock: (deskId, edge) => {
					void this.dockDesk(deskId, edge);
				},
			});
			this.desks.set(desk.id, surface);
			await surface.refresh();
		}

		const floatIds = new Set(floats.map((node) => node.id));
		for (const [id, surface] of this.floats) {
			if (floatIds.has(id)) continue;
			surface.dispose();
			this.floats.delete(id);
		}
		for (const node of floats) {
			let surface = this.floats.get(node.id);
			if (!surface) {
				surface = new FloatSurface({
					ctx: this.options.ctx,
					screen: this.options.screen,
					pool: this.pool,
					editorId: node.id,
					onFocus: (id) => {
						void this.focusFloat(id, false);
					},
					onDock: (id, edge) => {
						void this.dockEditor(id, edge);
					},
				});
				this.floats.set(node.id, surface);
			}
			await surface.refresh(node);
		}

		for (const [index, desk] of desks.entries()) {
			this.desks.get(desk.id)?.setLayout(index, desks.length);
		}
		for (const desk of desks) await this.desks.get(desk.id)?.refresh();
		for (const node of floats) await this.floats.get(node.id)?.refresh(node);

		const stored = await activeDesk(this.options.ctx.meta);
		const next =
			stored && deskIds.has(stored) ? stored : (desks[0]?.id ?? null);
		this.activeId = next;
		if (next && next !== stored)
			await setActiveDesk(this.options.ctx.meta, next);
		for (const [id, surface] of this.desks)
			surface.setActive(id === this.activeId);

		const storedFloat = await activeFloat(this.options.ctx.meta);
		this.activeFloatId =
			storedFloat && floatIds.has(storedFloat) ? storedFloat : null;
		for (const [id, surface] of this.floats)
			surface.setActive(id === this.activeFloatId);
		if (this.activeFloatId) this.floats.get(this.activeFloatId)?.bringToFront();

		const host = this.options.screen.host();
		if (host) {
			if (!this.screenMount) {
				this.screenMount = this.options.ctx.ui.mountScreen(
					host,
					(node) => {
						const desk = this.desks.get(node.id);
						if (desk) {
							return { element: desk.element };
						}
						if (node.type === "pane" || node.type === "split") return null;
						if (node.type === "command" && node.ref && "plugin" in node.ref && "name" in node.ref) {
							const ref = node.ref as unknown as { plugin: string; name: string };
							const commandState = node.state?.command as
								| { label?: string; icon?: string; description?: string }
								| undefined;
							const labelText = commandState?.label ?? ref.name;
							const icon = commandState?.icon;
							let button = this.commandButtons.get(node.id);
							if (!button) {
								button = document.createElement("button");
								button.type = "button";
								button.className = "topbar-button";
								button.dataset.command = `${ref.plugin}/${ref.name}`;
								button.addEventListener("click", () => {
									if (button?.dataset.dragged === "true") {
										delete button.dataset.dragged;
										return;
									}
									void this.options.ctx.commands.run(ref);
								});
								this.bindCommandDrag(button, node.id);
								this.commandButtons.set(node.id, button);
							}
							button.replaceChildren();
							if (icon) {
								const glyph = document.createElement("span");
								glyph.className = "topbar-icon";
								glyph.textContent = icon;
								button.append(glyph);
							}
							const label = document.createElement("span");
							label.className = "topbar-label";
							label.textContent = labelText;
							button.append(label);
							button.title = commandState?.description ?? labelText;
							return { element: button };
						}
						if (node.type === "note") {
							const noteId = noteIdOf(node);
							const note = noteId ? this.options.text.note(noteId) : undefined;
							const button = document.createElement("button");
							button.type = "button";
							button.className = "topbar-button";
							button.textContent = note?.title ?? "笔记";
							button.title = note?.title ?? "打开笔记";
							button.addEventListener("click", () => {
								if (button.dataset.dragged === "true") {
									delete button.dataset.dragged;
									return;
								}
								if (noteId)
									void this.options.ctx.commands.run({
										plugin: "text",
										name: "open",
										args: { id: noteId },
									});
							});
							this.bindCommandDrag(button, node.id);
							return { element: button };
						}
						const float = this.floats.get(node.id);
						if (float) return { element: float.element };
						const element = this.pool.element(node.id);
						if (!element) return null;
						const title = this.pool.title(node.id);
						return title ? { element, title } : { element };
					},
					{
						active: (containerId) => this.activeEditors.get(containerId) ?? null,
						onActivate: (containerId, childId) => {
							void (async () => {
								await setActiveEditor(
									this.options.ctx.meta,
									containerId,
									childId,
								);
								this.activeEditors.set(containerId, childId);
								await this.sync();
								this.pool.focus(childId);
							})();
						},
						onClose: (childId) => {
							void this.close(childId);
						},
						onDropTab: (childId, point, drop) => {
							void this.dropTab(childId, point, drop);
						},
					},
				);
			} else {
				this.screenMount.refresh();
			}
		}
	}

	async open(noteId: EntityId, deskId?: string, newView = false): Promise<void> {
		const preferred = deskId ?? this.activeId;
		await ensureDesk(this.options.ctx.workspace);
		await this.sync();
		const doc = this.options.ctx.workspace.doc();
		const existing = newView ? undefined : editorNodeFor(doc, noteId);
		if (existing) {
			if (isFloating(doc, existing.id)) {
				await this.focusFloat(existing.id);
				return;
			}
			const owner = deskNodeForEditor(doc, existing.id);
			if (owner) {
				await this.focusDesk(owner.id, false);
				await this.desks.get(owner.id)?.focusEditor(existing.id);
				await this.sync();
				return;
			}
		}
		const candidate =
			preferred && isDesk(doc.nodes[preferred]) ? preferred : this.activeId;
		const target = candidate ?? deskNode(doc)?.id;
		if (!target) throw new Error("没有可用的 desk");
		await this.focusDesk(target, false);
		const container = containerForOpen(this.options.ctx.workspace.doc(), target);
		const node = await placeEditor(
			this.options.ctx.workspace,
			container,
			noteId,
		);
		await this.sync();
		await this.desks.get(target)?.focusEditor(node.id);
		await this.sync();
	}

	async close(editorId: string): Promise<void> {
		if (this.disposed) return;
		if (!(await this.pool.flush(editorId))) {
			if (!this.disposed) this.options.screen.toast("保存失败，先不关闭");
			return;
		}
		// flush 期间 app 可能已经被切换仓库 / 关闭；此时 workspace 服务已失效。
		if (this.disposed) return;
		const doc = this.options.ctx.workspace.doc();
		const node = doc.nodes[editorId];
		if (!node) return;
		const owner = deskNodeForEditor(doc, editorId);
		const siblings = owner ? editorNodesFor(doc, owner.id) : [];
		const index = siblings.findIndex((candidate) => candidate.id === editorId);
		const next = siblings[index + 1] ?? siblings[index - 1];
		try {
			await this.options.ctx.workspace.apply({ op: "remove", id: editorId });
		} catch (error) {
			this.options.ctx.logger.error("关闭 editor 失败", error);
			return;
		}
		this.pool.dispose(editorId);
		if (owner)
			await setActiveEditor(this.options.ctx.meta, owner.id, next?.id ?? null);
		if (this.activeFloatId === editorId) {
			this.activeFloatId = null;
			await setActiveFloat(this.options.ctx.meta, null);
		}
		await this.sync();
	}

	private bindCommandDrag(button: HTMLButtonElement, id: string): void {
		button.addEventListener("pointerdown", (event) => {
			if (event.button !== 0) return;
			this.options.ctx.drag.begin(
				{ kind: "move", id },
				event,
				{
					threshold: 5,
					onMove: () => {
						button.dataset.dragged = "true";
					},
					onEnd: (state) => {
						if (!state.moved) return;
						const hit = document
							.elementFromPoint?.(state.event.clientX, state.event.clientY)
							?.closest<HTMLElement>(
								"[data-toolbar], .skein-root, .skein-viewport",
							);
						if (!hit) return;
						if (!hit.dataset.toolbar) {
							void this.moveCommandToCanvas(id, {
								x: state.event.clientX,
								y: state.event.clientY,
							});
							return;
						}
						const buttons = [
							...hit.querySelectorAll<HTMLElement>("button[data-node-id]"),
						].filter((candidate) => candidate.dataset.nodeId !== id);
						const index = buttons.filter((candidate) => {
							const rect = candidate.getBoundingClientRect();
							return state.event.clientX > rect.left + rect.width / 2;
						}).length;
						void this.options.ctx.workspace
							.apply({
								op: "move",
								id,
								parent: hit.dataset.toolbar,
								index,
							})
							.then(() => this.sync())
							.catch(() => undefined);
					},
				},
			);
			// 不阻止 pointerdown 的默认行为：没有拖动时让原生 click 正常触发，
			// 顶栏搜索 / 设置这类按钮才能稳定打开；真正拖动后由 touch-action 接管。
		});
	}

	private async moveCommandToCanvas(
		id: string,
		point: { x: number; y: number },
	): Promise<void> {
		const doc = this.options.ctx.workspace.doc();
		if (!doc.nodes[id]) return;
		const host = this.options.screen.host();
		const rect = host?.getBoundingClientRect();
		const world = this.options.ctx.ui.toWorld(doc.root, {
			x: point.x - (rect?.left ?? 0) - 70,
			y: point.y - (rect?.top ?? 0) - 20,
		});
		const note = doc.nodes[id]?.type === "note";
		await this.options.ctx.workspace.apply({
			op: "move",
			id,
			parent: doc.root,
			placement: {
				x: Math.round(world.x),
				y: Math.round(world.y),
				w: note ? 240 : 150,
				h: note ? 150 : 40,
			},
		});
		await this.sync();
	}

	private async dropTab(
		id: string,
		point: { x: number; y: number },
		drop: TabDrop,
	): Promise<void> {
		if (drop.mode === "dock-left" || drop.mode === "dock-right" || drop.mode === "dock-bottom") {
			await this.dockEditor(id, drop.mode.slice("dock-".length) as DockEdge);
			return;
		}
		if (drop.mode === "float") {
			await this.detachAt(id, point);
			return;
		}
		if (drop.mode === "duplicate") {
			await this.duplicateTab(id, point, drop);
			return;
		}
		if (drop.mode.startsWith("split-")) {
			await this.splitTab(id, drop);
			return;
		}
		await this.moveEditor(id, point, drop.containerId, drop.index);
	}

	private async duplicateTab(
		id: string,
		point: { x: number; y: number },
		drop: TabDrop,
	): Promise<void> {
		const doc = this.options.ctx.workspace.doc();
		const source = doc.nodes[id];
		if (!source) return;
		const noteId = noteIdOf(source);
		const container =
			drop.containerId ??
			parentOf(doc, id)?.id ??
			this.activeId ??
			deskNode(doc)?.id;
		if (!container) return;
		const node = noteId
			? await placeEditor(this.options.ctx.workspace, container, noteId)
			: await (async () => {
					const copy: Node = {
						...source,
						id: `view-${randomId()}`,
					};
					delete copy.children;
					await this.options.ctx.workspace.apply({
						op: "place",
						node: copy,
						parent: container,
					});
					return copy;
				})();
		await this.sync();
		await this.desks.get(this.activeId ?? "")?.focusEditor(node.id);
		if (drop.mode === "duplicate" && !drop.containerId) {
			await this.detachAt(node.id, point);
		}
	}

	private async splitTab(id: string, drop: TabDrop): Promise<void> {
		const doc = this.options.ctx.workspace.doc();
		const view = doc.nodes[id];
		if (!view) return;
		const orientation = drop.mode.includes("left") || drop.mode.includes("right") ? "row" : "column";
		const target =
			(drop.containerId ? doc.nodes[drop.containerId] : undefined) ??
			parentOf(doc, id);
		const desk =
			target?.type === "desk"
				? target
				: deskNodeForContainer(doc, target?.id ?? id);
		if (!desk) return;
		const existingSplit = (desk.children ?? [])
			.map((childId) => doc.nodes[childId])
			.find((node) => node?.type === "split");
		const newPane: Node = {
			id: `pane-${randomId()}`,
			type: "pane",
			children: [],
		};
		if (existingSplit) {
			const panes = paneNodesFor(doc, existingSplit.id);
			const targetPane =
				(target?.type === "pane" ? target : undefined) ??
				parentOf(doc, id)?.type === "pane"
					? parentOf(doc, id)
					: panes[0];
			if (!targetPane) return;
			const parent = parentOf(doc, targetPane.id);
			if (!parent || parent.type !== "split") return;
			const index = parent.children?.indexOf(targetPane.id) ?? 0;
			const inner: Node = {
				id: `split-${randomId()}`,
				type: "split",
				children: [],
				state: { split: { orientation, ratio: 0.5 } },
			};
			await this.options.ctx.workspace.apply({
				op: "place",
				node: inner,
				parent: parent.id,
				index,
			});
			await this.options.ctx.workspace.apply({
				op: "move",
				id: targetPane.id,
				parent: inner.id,
			});
			await this.options.ctx.workspace.apply({
				op: "place",
				node: newPane,
				parent: inner.id,
			});
		} else {
			const split: Node = {
				id: `split-${randomId()}`,
				type: "split",
				children: [],
				state: { split: { orientation, ratio: 0.5 } },
			};
			const paneA: Node = {
				id: `pane-${randomId()}`,
				type: "pane",
				children: [],
			};
			await this.options.ctx.workspace.apply({
				op: "place",
				node: split,
				parent: desk.id,
			});
			await this.options.ctx.workspace.apply({
				op: "place",
				node: paneA,
				parent: split.id,
			});
			await this.options.ctx.workspace.apply({
				op: "place",
				node: newPane,
				parent: split.id,
			});
			for (const childId of [...(desk.children ?? [])]) {
				if (childId === split.id || childId === id) continue;
				await this.options.ctx.workspace.apply({
					op: "move",
					id: childId,
					parent: paneA.id,
				});
			}
		}
		await this.options.ctx.workspace.apply({
			op: "move",
			id,
			parent: newPane.id,
		});
		await setActiveEditor(this.options.ctx.meta, newPane.id, id);
		await this.sync();
		await this.focusDesk(desk.id, false);
		await this.desks.get(desk.id)?.focusEditor(id);
	}

	/** tab 拖出 desk：落到另一个 desk 就换父，落到空白就变成该位置的浮窗。 */
	private async moveEditor(
		editorId: string,
		point: { x: number; y: number },
		targetDeskId?: string,
		index?: number,
	): Promise<void> {
		const doc = this.options.ctx.workspace.doc();
		const node = doc.nodes[editorId];
		if (!node || node.type !== "editor") return;
		const current = deskNodeForEditor(doc, editorId);
		if (targetDeskId) {
			const same = current?.id === targetDeskId;
			if (same) {
				const siblings = editorNodesFor(doc, targetDeskId);
				const from = siblings.findIndex((candidate) => candidate.id === editorId);
				if (index !== undefined && index !== from) {
					await this.options.ctx.workspace.apply({
						op: "move",
						id: editorId,
						parent: targetDeskId,
						index,
					});
					await this.sync();
				}
				await this.focusDesk(targetDeskId);
				await this.desks.get(targetDeskId)?.focusEditor(editorId);
				return;
			}
			await this.options.ctx.workspace.apply({
				op: "move",
				id: editorId,
				parent: targetDeskId,
				...(index === undefined ? {} : { index }),
			});
			await this.sync();
			await this.focusDesk(targetDeskId);
			await this.desks.get(targetDeskId)?.focusEditor(editorId);
			return;
		}
		await this.detachAt(editorId, point);
	}

	/** 把一个 editor 视图停靠到屏幕边缘；同边已有停靠面板就并进去。 */
	private async dockEditor(editorId: string, edge: DockEdge): Promise<void> {
		const doc = this.options.ctx.workspace.doc();
		if (!doc.nodes[editorId] || !doc.screenRoot) return;
		const sourceDesk = deskNodeForEditor(doc, editorId);
		const existing = deskNodes(doc).find((desk) => dockOf(desk)?.edge === edge);
		const targetId = existing?.id ?? `desk-${randomId()}`;
		if (existing) {
			if (parentOf(doc, editorId)?.id === existing.id) {
				await this.focusDesk(existing.id);
				await this.desks.get(existing.id)?.focusEditor(editorId);
				return;
			}
			await this.options.ctx.workspace.apply({
				op: "move",
				id: editorId,
				parent: existing.id,
			});
			await setActiveEditor(this.options.ctx.meta, existing.id, editorId);
		} else {
			const node: Node = {
				id: targetId,
				type: "desk",
				children: [],
				state: { panel: { dock: { edge, size: DEFAULT_DOCK_SIZE } } },
			};
			await this.options.ctx.workspace.apply({
				op: "place",
				node,
				parent: doc.screenRoot,
			});
			await this.options.ctx.workspace.apply({
				op: "move",
				id: editorId,
				parent: node.id,
			});
			await setActiveEditor(this.options.ctx.meta, node.id, editorId);
		}
		// 原来那个 desk 在最后一个 tab 被搬走后不应继续占着画布。
		if (sourceDesk && sourceDesk.id !== targetId) {
			const after = this.options.ctx.workspace.doc();
			if ((after.nodes[sourceDesk.id]?.children ?? []).length === 0) {
				await this.options.ctx.workspace.apply({ op: "remove", id: sourceDesk.id });
			}
		} else if (!sourceDesk) {
			// 浮窗停靠：顺手收走浮窗前留下的空 desk。
			const after = this.options.ctx.workspace.doc();
			const empty = deskNodes(after).find(
				(desk) =>
					desk.id !== targetId &&
					dockOf(desk) === undefined &&
					(desk.children ?? []).length === 0,
			);
			if (empty && deskNodes(after).length > 1) {
				await this.options.ctx.workspace.apply({ op: "remove", id: empty.id });
			}
		}
		await this.sync();
		await this.focusDesk(targetId);
		await this.desks.get(targetId)?.focusEditor(editorId);
	}

	/** 整个 desk 拖到屏幕边缘：同边已有停靠面板时把 tab 并过去。 */
	private async dockDesk(deskId: string, edge: DockEdge): Promise<void> {
		const doc = this.options.ctx.workspace.doc();
		const source = doc.nodes[deskId];
		if (!source || source.type !== "desk") return;
		const existing = deskNodes(doc).find(
			(desk) => desk.id !== deskId && dockOf(desk)?.edge === edge,
		);
		if (!existing) {
			await this.options.ctx.workspace.apply({
				op: "setState",
				id: deskId,
				role: "panel",
				patch: { dock: { edge, size: DEFAULT_DOCK_SIZE } },
			});
			await this.sync();
			await this.focusDesk(deskId);
			return;
		}
		const active = this.activeEditors.get(deskId);
		for (const childId of [...(source.children ?? [])]) {
			await this.options.ctx.workspace.apply({
				op: "move",
				id: childId,
				parent: existing.id,
			});
		}
		if (active) await setActiveEditor(this.options.ctx.meta, existing.id, active);
		await this.options.ctx.workspace.apply({ op: "remove", id: deskId });
		await this.sync();
		await this.focusDesk(existing.id);
		if (active) await this.desks.get(existing.id)?.focusEditor(active);
	}

	private async detachAt(
		editorId: string,
		point: { x: number; y: number },
	): Promise<void> {
		const doc = this.options.ctx.workspace.doc();
		if (!doc.screenRoot) return;
		const host = this.options.screen.host();
		const maxW = host?.clientWidth ?? 1280;
		const maxH = host?.clientHeight ?? 800;
		const w = Math.max(320, Math.min(540, maxW - 32));
		const h = Math.max(260, Math.min(520, maxH - 32));
		const x = Math.max(12, Math.min(point.x - w / 2, maxW - w - 12));
		const y = Math.max(12, Math.min(point.y - 24, maxH - h - 12));
		await this.options.ctx.workspace.apply({
			op: "move",
			id: editorId,
			parent: doc.screenRoot,
			placement: {
				x: Math.round(x),
				y: Math.round(y),
				w: Math.round(w),
				h: Math.round(h),
			},
		});
		await this.sync();
		await this.focusFloat(editorId);
	}

	async splitPane(): Promise<void> {
		await ensureDesk(this.options.ctx.workspace);
		await this.sync();
		const doc = this.options.ctx.workspace.doc();
		const desk = doc.nodes[this.activeId ?? ""] ?? deskNode(doc);
		if (!desk || desk.type !== "desk") return;
		const hasSplit = (desk.children ?? [])
			.map((id) => doc.nodes[id])
			.some((node) => node?.type === "split");
		if (hasSplit) {
			this.options.screen.toast("当前面板已经是分栏；把 tab 拖到另一个 pane 即可");
			return;
		}
		const views = editorNodesFor(doc, desk.id);
		const split: Node = {
			id: `split-${randomId()}`,
			type: "split",
			children: [],
			state: { split: { orientation: "row", ratio: 0.5 } },
		};
		const paneA: Node = { id: `pane-${randomId()}`, type: "pane", children: [] };
		const paneB: Node = { id: `pane-${randomId()}`, type: "pane", children: [] };
		await this.options.ctx.workspace.apply({
			op: "place",
			node: split,
			parent: desk.id,
		});
		await this.options.ctx.workspace.apply({
			op: "place",
			node: paneA,
			parent: split.id,
		});
		await this.options.ctx.workspace.apply({
			op: "place",
			node: paneB,
			parent: split.id,
		});
		for (const view of views) {
			await this.options.ctx.workspace.apply({
				op: "move",
				id: view.id,
				parent: paneA.id,
			});
		}
		if (views[0]) {
			await setActiveEditor(this.options.ctx.meta, paneA.id, views[0].id);
		}
		await this.sync();
		await this.focusDesk(desk.id, false);
		this.options.screen.toast("已拆分当前面板；从搜索打开的笔记会落到右侧 pane");
	}

	async detach(editorId?: string): Promise<void> {
		const doc = this.options.ctx.workspace.doc();
		const id = editorId ?? this.activeEditorId();
		if (!id) return;
		const node = doc.nodes[id];
		if (!node || node.type !== "editor") return;
		const parent = parentOf(doc, id);
		if (isDesk(parent)) {
			const box = floatPlacement(parent, this.options.screen);
			await this.options.ctx.workspace.apply({
				op: "move",
				id,
				parent: doc.screenRoot ?? doc.root,
				placement: box,
			});
			await this.sync();
			await this.focusFloat(id);
			return;
		}
		const target = this.activeId ?? deskNode(doc)?.id;
		if (!target) return;
		await this.options.ctx.workspace.apply({ op: "move", id, parent: target });
		await this.sync();
		await this.focusDesk(target, false);
		await this.desks.get(target)?.focusEditor(id);
	}

	async focusDesk(deskId: string, focus = true): Promise<void> {
		if (!this.desks.has(deskId)) await this.sync();
		if (this.activeId === deskId) {
			if (focus) this.desks.get(deskId)?.focusActive();
			return;
		}
		this.activeId = deskId;
		for (const [id, surface] of this.desks)
			surface.setActive(id === this.activeId);
		await setActiveDesk(this.options.ctx.meta, deskId);
		if (focus) this.desks.get(deskId)?.focusActive();
	}

	async focusFloat(editorId: string, focus = true): Promise<void> {
		if (!this.floats.has(editorId)) await this.sync();
		this.activeFloatId = editorId;
		for (const [id, surface] of this.floats) surface.setActive(id === editorId);
		await setActiveFloat(this.options.ctx.meta, editorId);
		const surface = this.floats.get(editorId);
		surface?.bringToFront();
		if (focus) surface?.focus();
	}

	async split(): Promise<void> {
		await ensureDesk(this.options.ctx.workspace);
		await this.sync();
		const doc = this.options.ctx.workspace.doc();
		const desks = deskNodes(doc);
		const current = doc.nodes[this.activeId ?? ""] ?? desks[0];
		if (!current || !doc.screenRoot) return;
		const host = this.options.screen.host();
		const hostWidth =
			host?.clientWidth && host.clientWidth > 0 ? host.clientWidth : 1280;
		const hostHeight =
			host?.clientHeight && host.clientHeight > 0 ? host.clientHeight : 800;
		const gap = 12;
		const vertical = hostWidth < 900;
		const width = vertical
			? Math.max(280, hostWidth - 24)
			: Math.max(280, Math.floor((hostWidth - 24 - gap) / 2));
		const height = vertical
			? Math.max(220, Math.floor((hostHeight - 72 - gap - 16) / 2))
			: 656;
		const box = current.placement ?? { x: 12, y: 72, w: width, h: height };
		if (desks.length === 1) {
			await this.options.ctx.workspace.apply({
				op: "setPlacement",
				id: current.id,
				box: { x: 12, y: box.y, w: width, h: height },
			});
		}
		const node: Node = {
			id: `desk-${randomId()}`,
			type: "desk",
			children: [],
			placement: vertical
				? { x: 12, y: 72 + height + gap, w: width, h: height }
				: { x: 24 + width, y: box.y, w: width, h: height },
		};
		await this.options.ctx.workspace.apply({
			op: "place",
			node,
			parent: doc.screenRoot,
		});
		await this.sync();
		await this.focusDesk(node.id);
		this.options.screen.toast("已拆出新分栏；从此处打开的笔记会落在新分栏");
	}

	async dispose(): Promise<void> {
		if (this.disposed) return;
		this.disposed = true;
		this.screenMount?.dispose();
		this.screenMount = null;
		this.commandButtons.clear();
		for (const dispose of this.disposers.splice(0)) dispose();
		await this.pool.flushAll();
		for (const surface of this.desks.values()) await surface.dispose();
		for (const surface of this.floats.values()) surface.dispose();
		this.desks.clear();
		this.floats.clear();
		this.pool.disposeAll();
	}
}

function floatPlacement(
	desk: Node,
	screen: Screen,
): { x: number; y: number; w: number; h: number } {
	const host = screen.host();
	const maxW = host?.clientWidth ?? 1280;
	const maxH = host?.clientHeight ?? 800;
	const base = desk.placement ?? { x: 840, y: 72, w: 576, h: 656 };
	const w = Math.max(320, Math.min(540, maxW - 32));
	const h = Math.max(260, Math.min(520, maxH - 32));
	const x = Math.max(16, Math.min(base.x - 24, maxW - w - 16));
	const y = Math.max(16, Math.min(base.y + 48, maxH - h - 16));
	return {
		x: Math.round(x),
		y: Math.round(y),
		w: Math.round(w),
		h: Math.round(h),
	};
}
