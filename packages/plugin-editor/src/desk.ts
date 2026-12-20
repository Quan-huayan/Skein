import type { Node, Screen } from "@skein/protocol";
import type { Context } from "cordis";
import type { ViewPool } from "./pool.js";
import {
	DEFAULT_DOCK_SIZE,
	MIN_DOCK_SIZE,
	deskNodes,
	dockOf,
	parentOf,
	setActiveEditor,
	type DockEdge,
} from "./state.js";

interface EditorDeskOptions {
	ctx: Context;
	screen: Screen;
	pool: ViewPool;
	deskId: string;
	onFocusDesk(deskId: string): void;
	onCloseEditor(editorId: string): void;
	onMoveEditor(
		editorId: string,
		point: { x: number; y: number },
		targetDeskId?: string,
		index?: number,
	): void;
	/** 多分栏时即使空着也显示，否则拆栏看起来像没反应。 */
	showEmpty?(): boolean;
	/** 把整个 desk 停靠到 screen 边缘；由 host 统一处理已有停靠面板的合并。 */
	onDock?(deskId: string, edge: DockEdge): void;
}

const STYLE_ID = "skein-desk-style";
const CSS = `
.skein-desk { position: absolute; display: flex; flex-direction: column; pointer-events: auto;
  min-width: 280px; min-height: 220px; background: var(--skein-bg);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-l); overflow: hidden;
  box-shadow: var(--skein-shadow-3); font: var(--skein-ui-size)/1.4 var(--skein-font-ui); }
.skein-desk[hidden] { display: none; }
.skein-desk:focus { outline: none; }
.skein-desk.is-active-desk { border-color: var(--skein-accent-line); }
.skein-desk[data-dock] { border-radius: 0; box-shadow: var(--skein-shadow-2); z-index: 2 !important;
  min-width: 0; min-height: 0; }
.skein-desk[data-dock="left"] { border-left: 0; border-top: 0; border-bottom: 0; border-right: 1px solid var(--skein-border-strong); }
.skein-desk[data-dock="right"] { border-right: 0; border-top: 0; border-bottom: 0; border-left: 1px solid var(--skein-border-strong); }
.skein-desk[data-dock="bottom"] { border-bottom: 0; border-left: 0; border-right: 0; border-top: 1px solid var(--skein-border-strong); }
.skein-desk[data-dock] .skein-desk-resize { display: none; }
.skein-desk-dock-handle { position: absolute; z-index: 4; background: transparent; touch-action: none; }
.skein-desk-dock-handle::after { content: ''; position: absolute; inset: 0; background: var(--skein-accent);
  opacity: 0; transition: opacity .12s ease; }
.skein-desk-dock-handle:hover::after, .skein-desk-dock-handle.is-active::after { opacity: .45; }
.skein-desk[data-dock="left"] .skein-desk-dock-handle { top: 0; right: 0; bottom: 0; width: 5px; cursor: ew-resize; }
.skein-desk[data-dock="right"] .skein-desk-dock-handle { top: 0; left: 0; bottom: 0; width: 5px; cursor: ew-resize; }
.skein-desk[data-dock="bottom"] .skein-desk-dock-handle { left: 0; right: 0; top: 0; height: 5px; cursor: ns-resize; }
.skein-desk-head { display: flex; align-items: stretch; flex: none; min-height: 35px;
  background: var(--skein-bg-secondary); border-bottom: 1px solid var(--skein-border);
  cursor: grab; user-select: none; }
.skein-desk-head:active { cursor: grabbing; }
.skein-desk-head[hidden] { display: none; }
.skein-desk-tabs { display: flex; align-items: stretch; flex: 1; min-width: 0; overflow-x: auto;
  scrollbar-width: none; }
.skein-desk-tabs::-webkit-scrollbar { display: none; }
.skein-desk-tab { position: relative; display: flex; align-items: center; gap: 6px; min-width: 0;
  max-width: 210px; padding: 0 7px 0 12px; color: var(--skein-text-muted); background: transparent;
  border: 0; border-right: 1px solid var(--skein-border); font: 12px/1.2 var(--skein-font-ui);
  cursor: pointer; white-space: nowrap; transition: color .12s ease, background .12s ease; }
.skein-desk-tab:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-desk-tab.is-active { color: var(--skein-text); background: var(--skein-bg);
  box-shadow: inset 0 2px 0 var(--skein-accent); }
.skein-desk-tab:focus-visible { outline: 2px solid var(--skein-accent); outline-offset: -2px; }
.skein-desk-tab-title { overflow: hidden; text-overflow: ellipsis; }
.skein-desk-tab-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--skein-warning); flex: none; }
.skein-desk-tab-close { display: inline-flex; align-items: center; justify-content: center; width: 18px;
  height: 18px; border-radius: var(--skein-radius-s); color: var(--skein-text-faint); background: none;
  border: 0; cursor: pointer; font: 11px/1 var(--skein-font-ui); opacity: 0;
  transition: opacity .12s ease, background .12s ease; }
.skein-desk-tab:hover .skein-desk-tab-close, .skein-desk-tab-close:focus-visible { opacity: .75; }
.skein-desk-tab-close:hover { opacity: 1; color: var(--skein-danger); background: var(--skein-danger-soft); }
.skein-desk-body { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.skein-desk-body > .skein-editor { position: absolute; inset: 0; border: 0; border-radius: 0; box-shadow: none; }
.skein-desk-body > .skein-editor[hidden] { display: none; }
.skein-desk-resize { position: absolute; right: 0; bottom: 0; width: 14px; height: 14px; cursor: nwse-resize;
  touch-action: none;
  background: linear-gradient(135deg, transparent 55%, var(--skein-border-strong) 56%, var(--skein-border-strong) 62%, transparent 63%);
  opacity: .5; z-index: 2; }
.skein-desk-resize:hover { opacity: .9; }
.skein-desk-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  color: var(--skein-text-faint); font-size: 12px; text-align: center; padding: 24px; }
.skein-desk-empty[hidden] { display: none; }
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

/**
 * desk 的 panel shell：只负责 placement / 拖动 / 缩放 / active。
 * tab 条、split、pane、视图都由 ScreenRenderer 的 role 树渲染。
 */
export class EditorDesk {
	readonly element: HTMLElement;
	private readonly resizeEl: HTMLElement;
	private readonly dockHandle: HTMLElement;
	private dockPreview: HTMLElement | null = null;
	private readonly disposers: Array<() => void> = [];
	private deskIndex = 0;
	private deskCount = 1;
	private mounted = false;
	private refreshing: Promise<void> = Promise.resolve();
	private drag: {
		kind: "move" | "resize" | "dock-resize";
		pointerId: number;
		startX: number;
		startY: number;
		box: { x: number; y: number; w: number; h: number };
		edge?: DockEdge;
	} | null = null;

	constructor(private readonly options: EditorDeskOptions) {
		injectStyle();
		const element = document.createElement("section");
		element.className = "skein-desk";
		element.dataset.desk = options.deskId;
		element.tabIndex = -1;
		element.hidden = true;
		const resize = document.createElement("div");
		resize.className = "skein-desk-resize";
		resize.title = "拖动调整写作面板大小";
		const dockHandle = document.createElement("div");
		dockHandle.className = "skein-desk-dock-handle";
		dockHandle.title = "拖动调整停靠宽度 / 高度";
		dockHandle.hidden = true;
		element.append(resize, dockHandle);
		this.element = element;
		this.resizeEl = resize;
		this.dockHandle = dockHandle;

		element.addEventListener(
			"pointerdown",
			(event) => {
				this.options.onFocusDesk(options.deskId);
				const target = event.target as HTMLElement | null;
				if (target?.closest(".skein-desk-head")) this.beginDrag("move", event);
			},
			true,
		);
		element.addEventListener(
			"keydown",
			() => this.options.onFocusDesk(options.deskId),
			true,
		);
		resize.addEventListener("pointerdown", (event) =>
			this.beginDrag("resize", event),
		);
		dockHandle.addEventListener("pointerdown", (event) =>
			this.beginDockResize(event),
		);
		const onResize = () => {
			void this.refresh();
		};
		window.addEventListener("resize", onResize);
		this.disposers.push(() => window.removeEventListener("resize", onResize));
		this.mount();

		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented) return;
			const target = event.target as HTMLElement | null;
			if (!target || !target.closest(".skein-desk")) return;
			if (target.closest(".cm-panels, .cm-search")) return;
			const active = this.activeTabId();
			if (!active) return;
			event.preventDefault();
			this.options.onCloseEditor(active);
		};
		document.addEventListener("keydown", onKey);
		this.disposers.push(() => document.removeEventListener("keydown", onKey));

		this.disposers.push(
			options.ctx.on("ui/mounted", () => {
				this.mount();
				void this.refresh();
			}),
			options.ctx.on("workspace/applied", () => {
				void this.refresh();
			}),
			options.ctx.on("meta/changed", (event) => {
				if (event.key === "screen.state" || event.key === "screen.activeDesk")
					void this.refresh();
			}),
		);
	}

	private mount(): void {
		const host = this.options.screen.host();
		if (!host || (this.mounted && this.element.isConnected)) return;
		host.append(this.element);
		this.mounted = true;
	}

	async focusEditor(id: string): Promise<void> {
		const doc = this.options.ctx.workspace.doc();
		const parent = parentOf(doc, id);
		const container = parent?.type === "pane" ? parent.id : this.options.deskId;
		await setActiveEditor(this.options.ctx.meta, container, id);
		await this.refresh();
		this.options.pool.focus(id);
	}

	activeEditor(): string | undefined {
		return this.activeTabId() ?? undefined;
	}

	focusActive(): void {
		const active = this.activeTabId();
		if (active) this.options.pool.focus(active);
		else this.element.focus();
	}

	closeActive(): void {
		const active = this.activeTabId();
		if (active) this.options.onCloseEditor(active);
	}

	private activeTabId(): string | null {
		return (
			this.element.querySelector<HTMLElement>(
				'.skein-desk-tab[aria-selected="true"]',
			)?.dataset.editorId ?? null
		);
	}

	get bodyElement(): HTMLElement {
		return this.element;
	}

	refresh(): Promise<void> {
		this.refreshing = this.refreshing
			.then(() => this.refreshNow())
			.catch((error: unknown) => {
				this.options.ctx.logger.error("editor desk refresh 失败", error);
			});
		return this.refreshing;
	}

	private async refreshNow(): Promise<void> {
		const doc = this.options.ctx.workspace.doc();
		const desk = doc.nodes[this.options.deskId];
		if (desk?.type !== "desk") {
			this.element.hidden = true;
			return;
		}
		const hasChildren = (desk.children ?? []).length > 0;
		// 空的普通 desk 在分栏时保留提示，方便拖入；空的停靠槽只留作收回目标，不占屏幕。
		this.element.hidden =
			!hasChildren && (dockOf(desk) !== undefined || !this.options.showEmpty?.());
		this.applyPlacement(desk);
	}

	setLayout(index: number, count: number): void {
		this.deskIndex = index;
		this.deskCount = count;
	}

	setActive(active: boolean): void {
		this.element.classList.toggle("is-active-desk", active);
	}

	private applyPlacement(desk: Node): void {
		if (this.drag) return;
		const dock = dockOf(desk);
		this.dockHandle.hidden = dock === undefined;
		if (dock) {
			this.element.dataset.dock = dock.edge;
			this.element.classList.add("is-docked");
			this.applyDockPlacement(dock.edge, dock.size);
			return;
		}
		delete this.element.dataset.dock;
		this.element.classList.remove("is-docked");
		const host = this.options.screen.host();
		const maxW = host?.clientWidth ?? 0;
		const maxH = host?.clientHeight ?? 0;
		if (maxW > 0 && maxW < 900 && this.deskCount > 1) {
			const gap = 12;
			const w = Math.max(280, maxW - 24);
			const h = Math.max(
				220,
				Math.floor((maxH - 72 - gap - 16) / this.deskCount),
			);
			this.element.style.left = "12px";
			this.element.style.top = `${72 + this.deskIndex * (h + gap)}px`;
			this.element.style.width = `${w}px`;
			this.element.style.height = `${h}px`;
			return;
		}
		const box = desk.placement ?? { x: 840, y: 72, w: 576, h: 656 };
		const w = Math.max(280, Math.min(box.w, maxW > 0 ? maxW - 24 : box.w));
		const h = Math.max(220, Math.min(box.h, maxH > 0 ? maxH - 24 : box.h));
		const x = Math.max(8, Math.min(box.x, maxW > 0 ? maxW - w - 8 : box.x));
		const y = Math.max(8, Math.min(box.y, maxH > 0 ? maxH - h - 8 : box.y));
		this.element.style.left = `${x}px`;
		this.element.style.top = `${y}px`;
		this.element.style.width = `${w}px`;
		this.element.style.height = `${h}px`;
	}

	private applyDockPlacement(edge: DockEdge, size: number): void {
		const host = this.options.screen.host();
		const width = host?.clientWidth ?? 1280;
		const height = host?.clientHeight ?? 800;
		const clamped = Math.round(
			Math.max(MIN_DOCK_SIZE, Math.min(size, edge === "bottom" ? height * 0.62 : width * 0.46)),
		);
		// 侧边停靠让出底部停靠的高度；否则左右面板会被底部面板盖住一角。
		const bottom = deskNodes(this.options.ctx.workspace.doc()).find(
			(desk) =>
				desk.id !== this.options.deskId &&
				dockOf(desk)?.edge === "bottom" &&
				(desk.children?.length ?? 0) > 0,
		);
		const bottomSize = bottom
			? Math.round(
					Math.max(
						MIN_DOCK_SIZE,
						Math.min(dockOf(bottom)?.size ?? 0, height * 0.62),
					),
				)
			: 0;
		if (edge === "left") {
			this.element.style.left = "0px";
			this.element.style.top = "0px";
			this.element.style.width = `${clamped}px`;
			this.element.style.height = `${Math.max(120, height - bottomSize)}px`;
		} else if (edge === "right") {
			// 右上角是浮动顶栏；右侧停靠从它下面开始，tab 条不会被按钮盖住。
			const top = Math.min(56, Math.max(0, height - 240));
			this.element.style.left = `${Math.max(0, width - clamped)}px`;
			this.element.style.top = `${top}px`;
			this.element.style.width = `${clamped}px`;
			this.element.style.height = `${Math.max(120, height - top - bottomSize)}px`;
		} else {
			this.element.style.left = "0px";
			this.element.style.top = `${Math.max(0, height - clamped)}px`;
			this.element.style.width = `${width}px`;
			this.element.style.height = `${clamped}px`;
		}
	}

	private dockEdgeAt(clientX: number, clientY: number): DockEdge | null {
		const host = this.options.screen.host();
		if (!host) return null;
		const rect = host.getBoundingClientRect();
		const threshold = Math.min(56, Math.max(28, Math.min(rect.width, rect.height) * 0.08));
		if (clientX - rect.left <= threshold) return "left";
		if (rect.right - clientX <= threshold) return "right";
		if (rect.bottom - clientY <= threshold) return "bottom";
		return null;
	}

	private showDockPreview(edge: DockEdge): void {
		const host = this.options.screen.host();
		if (!host) return;
		if (!this.dockPreview) {
			this.dockPreview = document.createElement("div");
			this.dockPreview.className = "skein-dock-preview";
			host.append(this.dockPreview);
		}
		this.dockPreview.dataset.edge = edge;
		this.dockPreview.textContent =
			edge === "left" ? "停靠到左侧" : edge === "right" ? "停靠到右侧" : "停靠到底部";
	}

	private hideDockPreview(): void {
		this.dockPreview?.remove();
		this.dockPreview = null;
	}

	private beginDrag(kind: "move" | "resize", event: PointerEvent): void {
		if (event.button !== 0) return;
		const target = event.target as HTMLElement | null;
		if (
			kind === "move" &&
			target?.closest("button, .skein-desk-tab, .skein-desk-resize, .skein-desk-dock-handle")
		)
			return;
		const desk = this.options.ctx.workspace.doc().nodes[this.options.deskId];
		if (desk?.type !== "desk") return;
		const dock = dockOf(desk);
		const rect = this.element.getBoundingClientRect();
		const box = dock
			? { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
			: (desk.placement ?? {
					x: rect.left,
					y: rect.top,
					w: rect.width,
					h: rect.height,
				});
		this.drag = {
			kind,
			pointerId: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			box: { x: box.x, y: box.y, w: box.w, h: box.h },
		};
		this.element.setPointerCapture?.(event.pointerId);
		let edge: DockEdge | null = null;
		const move = (moveEvent: PointerEvent) => {
			if (!this.drag || moveEvent.pointerId !== this.drag.pointerId) return;
			const dx = moveEvent.clientX - this.drag.startX;
			const dy = moveEvent.clientY - this.drag.startY;
			if (this.drag.kind === "move") {
				if (!dock) {
					this.element.style.left = `${this.drag.box.x + dx}px`;
					this.element.style.top = `${this.drag.box.y + dy}px`;
				}
				// 停靠面板也可以拖到另一条边重新停靠；只有拖离边缘才变浮窗。
				edge = this.dockEdgeAt(moveEvent.clientX, moveEvent.clientY);
				if (edge) this.showDockPreview(edge);
				else this.hideDockPreview();
			} else {
				this.element.style.width = `${Math.max(280, this.drag.box.w + dx)}px`;
				this.element.style.height = `${Math.max(220, this.drag.box.h + dy)}px`;
			}
			moveEvent.preventDefault();
		};
		const up = (upEvent: PointerEvent) => {
			if (!this.drag || upEvent.pointerId !== this.drag.pointerId) return;
			const active = this.drag;
			const host = this.options.screen.host();
			const maxW = host?.clientWidth ?? 0;
			const maxH = host?.clientHeight ?? 0;
			const dx = upEvent.clientX - active.startX;
			const dy = upEvent.clientY - active.startY;
			const moved = Math.hypot(dx, dy) > 6;
			this.drag = null;
			cleanup();
			this.hideDockPreview();
			// 只是点标题栏 / 手柄时不要写 placement；停靠面板的整屏几何会污染以后拖出的位置。
			if (!moved) return;

			if (kind === "move" && dock) {
				if (edge) {
					// 同一条边是幂等；另一条边由 host 合并到该边的停靠面板。
					this.options.onDock?.(desk.id, edge);
					return;
				}
				// 从停靠状态真正拖离边缘：变成浮窗。停靠时的整屏尺寸不作为浮窗尺寸。
				const baseW = desk.placement?.w ?? active.box.w;
				const baseH = desk.placement?.h ?? 560;
				const w = Math.max(320, Math.min(baseW, maxW > 0 ? maxW - 32 : baseW, 540));
				const h = Math.max(260, Math.min(baseH, maxH > 0 ? maxH - 32 : baseH, 560));
				const x = Math.max(12, Math.min(upEvent.clientX - w / 2, maxW > 0 ? maxW - w - 12 : upEvent.clientX));
				const y = Math.max(12, Math.min(upEvent.clientY - 24, maxH > 0 ? maxH - h - 12 : upEvent.clientY));
				void this.options.ctx.workspace
					.apply({ op: "setState", id: desk.id, role: "panel", patch: null })
					.then(() =>
						this.options.ctx.workspace.apply({
							op: "setPlacement",
							id: desk.id,
							box: { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) },
						}),
					)
					.then(() => this.refresh())
					.catch(() => undefined);
				return;
			}

			if (kind === "move" && !dock && edge) {
				this.options.onDock?.(desk.id, edge);
				return;
			}

			const next =
				kind === "move"
					? { ...active.box, x: active.box.x + dx, y: active.box.y + dy }
					: {
							...active.box,
							w: Math.max(280, active.box.w + dx),
							h: Math.max(220, active.box.h + dy),
						};
			const w = Math.max(280, Math.min(next.w, maxW > 0 ? maxW - 16 : next.w));
			const h = Math.max(220, Math.min(next.h, maxH > 0 ? maxH - 16 : next.h));
			const x = Math.max(0, Math.min(next.x, maxW > 0 ? maxW - w : next.x));
			const y = Math.max(0, Math.min(next.y, maxH > 0 ? maxH - h : next.y));
			void this.options.ctx.workspace
				.apply({ op: "setPlacement", id: desk.id, box: { x, y, w, h } })
				.then(() => this.refresh())
				.catch(() => undefined);
		};
		const cleanup = () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", up);
		};
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", up);
	}

	private beginDockResize(event: PointerEvent): void {
		if (event.button !== 0) return;
		const desk = this.options.ctx.workspace.doc().nodes[this.options.deskId];
		const dock = dockOf(desk);
		if (!dock || !desk) return;
		event.preventDefault();
		event.stopPropagation();
		this.dockHandle.classList.add("is-active");
		this.dockHandle.setPointerCapture?.(event.pointerId);
		const host = this.options.screen.host();
		const width = host?.clientWidth ?? 1280;
		const height = host?.clientHeight ?? 800;
		const start = dock.size;
		const startX = event.clientX;
		const startY = event.clientY;
		let size = start;
		const move = (moveEvent: PointerEvent) => {
			const dx = moveEvent.clientX - startX;
			const dy = moveEvent.clientY - startY;
			const raw =
				dock.edge === "left" ? start + dx : dock.edge === "right" ? start - dx : start - dy;
			const limit =
				dock.edge === "bottom" ? height * 0.62 : width * 0.46;
			size = Math.round(Math.max(MIN_DOCK_SIZE, Math.min(raw, limit)));
			if (dock.edge === "left") {
				this.element.style.width = `${size}px`;
			} else if (dock.edge === "right") {
				this.element.style.left = `${Math.max(0, width - size)}px`;
				this.element.style.width = `${size}px`;
			} else {
				this.element.style.top = `${Math.max(0, height - size)}px`;
				this.element.style.height = `${size}px`;
			}
			moveEvent.preventDefault();
		};
		const up = () => {
			cleanup();
			this.dockHandle.classList.remove("is-active");
			void this.options.ctx.workspace
				.apply({
					op: "setState",
					id: this.options.deskId,
					role: "panel",
					patch: { dock: { edge: dock.edge, size } },
				})
				.then(() => this.refresh())
				.catch(() => undefined);
		};
		const cleanup = () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", up);
		};
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", up);
	}

	async dispose(): Promise<void> {
		for (const dispose of this.disposers.splice(0)) dispose();
		this.hideDockPreview();
		this.element.remove();
	}
}
