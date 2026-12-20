import type { Node, Screen } from "@skein/protocol";
import type { Context } from "cordis";
import type { ViewPool } from "./pool.js";
import type { DockEdge } from "./state.js";

interface FloatSurfaceOptions {
	ctx: Context;
	screen: Screen;
	pool: ViewPool;
	editorId: string;
	onFocus(editorId: string): void;
	onDock?(editorId: string, edge: DockEdge): void;
}

const STYLE_ID = "skein-float-style";
const CSS = `
.skein-float { position: absolute; display: flex; flex-direction: column; pointer-events: auto;
  min-width: 320px; min-height: 220px; background: var(--skein-bg);
  border: 1px solid var(--skein-border-strong); border-radius: var(--skein-radius-l);
  overflow: hidden; box-shadow: var(--skein-shadow-3);
  font: var(--skein-ui-size)/1.4 var(--skein-font-ui); }
.skein-float[hidden] { display: none; }
.skein-float:focus { outline: none; }
.skein-float.is-active { border-color: var(--skein-accent-line); }
.skein-float > .skein-editor { position: absolute; inset: 0; border: 0; border-radius: 0; box-shadow: none; }
.skein-float-resize { position: absolute; right: 0; bottom: 0; width: 16px; height: 16px;
  cursor: nwse-resize; touch-action: none; z-index: 2; opacity: .45;
  background: linear-gradient(135deg, transparent 52%, var(--skein-border-strong) 53%, var(--skein-border-strong) 60%, transparent 61%); }
.skein-float:hover .skein-float-resize, .skein-float-resize:hover { opacity: .9; }
`;

let styleInjected = false;
let floatZ = 200;

function injectStyle(): void {
	if (styleInjected || typeof document === "undefined") return;
	styleInjected = true;
	const style = document.createElement("style");
	style.id = STYLE_ID;
	style.textContent = CSS;
	document.head.appendChild(style);
}

/**
 * 浮窗编辑器：editor 节点直接挂在 screenRoot 下时的渲染面。
 *
 * 和 desk 共用 ViewPool 里的同一个 EditorView；分离 / 收回只是换父容器，
 * 不销毁视图，所以 undo、光标、未保存内容都跟着走。
 */
export class FloatSurface {
	readonly element: HTMLElement;
	private drag: {
		kind: "move" | "resize";
		pointerId: number;
		startX: number;
		startY: number;
		box: { x: number; y: number; w: number; h: number };
	} | null = null;
	private mounted = false;
	private dockPreview: HTMLElement | null = null;
	private readonly disposers: Array<() => void> = [];

	constructor(private readonly options: FloatSurfaceOptions) {
		injectStyle();
		const element = document.createElement("section");
		element.className = "skein-float";
		element.dataset.floatEditor = options.editorId;
		element.tabIndex = -1;
		element.hidden = true;
		const resize = document.createElement("div");
		resize.className = "skein-float-resize";
		resize.title = "拖动调整浮窗大小";
		element.append(resize);
		this.element = element;

		element.addEventListener(
			"pointerdown",
			() => this.options.onFocus(options.editorId),
			true,
		);
		element.addEventListener(
			"keydown",
			() => this.options.onFocus(options.editorId),
			true,
		);
		element.addEventListener(
			"pointerdown",
			(event) => this.beginDrag("move", event),
			true,
		);
		resize.addEventListener("pointerdown", (event) => {
			event.stopPropagation();
			this.beginDrag("resize", event);
		});
		const onResize = () => {
			const doc = this.options.ctx.workspace.doc();
			const node = doc.nodes[options.editorId];
			if (node) this.applyPlacement(node);
		};
		window.addEventListener("resize", onResize);
		this.disposers.push(() => window.removeEventListener("resize", onResize));
		this.mount();
		this.disposers.push(
			options.ctx.on("ui/mounted", () => {
				this.mount();
				this.reapply();
			}),
		);
	}

	private mount(): void {
		const host = this.options.screen.host();
		if (!host || (this.mounted && this.element.isConnected)) return;
		host.append(this.element);
		this.mounted = true;
	}

	private reapply(): void {
		const doc = this.options.ctx.workspace.doc();
		const node = doc.nodes[this.options.editorId];
		if (node) this.applyPlacement(node);
	}

	async refresh(node: Node): Promise<void> {
		const view = await this.options.pool.get(node);
		if (!view) {
			this.element.hidden = true;
			return;
		}
		this.element.hidden = false;
		this.options.pool.attach(node.id, this.element);
		view.element.hidden = false;
		this.applyPlacement(node);
	}

	focus(): void {
		this.options.pool.focus(this.options.editorId);
		if (!this.options.pool.has(this.options.editorId)) this.element.focus();
	}

	private applyPlacement(node: Node): void {
		if (this.drag) return;
		const host = this.options.screen.host();
		const maxW = host?.clientWidth ?? 0;
		const maxH = host?.clientHeight ?? 0;
		const box = node.placement ?? { x: 860, y: 96, w: 540, h: 520 };
		const w = Math.max(320, Math.min(box.w, maxW > 0 ? maxW - 32 : box.w));
		const h = Math.max(220, Math.min(box.h, maxH > 0 ? maxH - 32 : box.h));
		const x = Math.max(8, Math.min(box.x, maxW > 0 ? maxW - w - 8 : box.x));
		const y = Math.max(8, Math.min(box.y, maxH > 0 ? maxH - h - 8 : box.y));
		this.element.style.left = `${x}px`;
		this.element.style.top = `${y}px`;
		this.element.style.width = `${w}px`;
		this.element.style.height = `${h}px`;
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
		if (kind === "move") {
			const target = event.target as HTMLElement | null;
			if (!target?.closest(".skein-editor-head")) return;
			if (
				target.closest(
					"button, input, .skein-editor-tab, .skein-editor-modes, .skein-editor-path",
				)
			)
				return;
		}
		const node = this.options.ctx.workspace.doc().nodes[this.options.editorId];
		if (!node) return;
		const rect = this.element.getBoundingClientRect();
		const box = node.placement ?? {
			x: rect.left,
			y: rect.top,
			w: rect.width,
			h: rect.height,
		};
		this.drag = {
			kind,
			pointerId: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			box: { x: box.x, y: box.y, w: box.w, h: box.h },
		};
		this.element.setPointerCapture?.(event.pointerId);
		const move = (moveEvent: PointerEvent) => {
			if (!this.drag || moveEvent.pointerId !== this.drag.pointerId) return;
			const dx = moveEvent.clientX - this.drag.startX;
			const dy = moveEvent.clientY - this.drag.startY;
			if (this.drag.kind === "move") {
				this.element.style.left = `${this.drag.box.x + dx}px`;
				this.element.style.top = `${this.drag.box.y + dy}px`;
				const edge = this.dockEdgeAt(moveEvent.clientX, moveEvent.clientY);
				if (edge) this.showDockPreview(edge);
				else this.hideDockPreview();
			} else {
				this.element.style.width = `${Math.max(320, this.drag.box.w + dx)}px`;
				this.element.style.height = `${Math.max(220, this.drag.box.h + dy)}px`;
			}
			event.preventDefault();
		};
		const up = (upEvent: PointerEvent) => {
			if (!this.drag || upEvent.pointerId !== this.drag.pointerId) return;
			const host = this.options.screen.host();
			const maxW = host?.clientWidth ?? 0;
			const maxH = host?.clientHeight ?? 0;
			const dx = upEvent.clientX - this.drag.startX;
			const dy = upEvent.clientY - this.drag.startY;
			const moved = Math.hypot(dx, dy) > 6;
			const edge = this.dockEdgeAt(upEvent.clientX, upEvent.clientY);
			this.hideDockPreview();
			if (!moved) {
				this.drag = null;
				cleanup();
				return;
			}
			if (this.drag.kind === "move" && edge) {
				this.drag = null;
				cleanup();
				this.options.onDock?.(this.options.editorId, edge);
				return;
			}
			const next =
				this.drag.kind === "move"
					? {
							...this.drag.box,
							x: this.drag.box.x + dx,
							y: this.drag.box.y + dy,
						}
					: {
							...this.drag.box,
							w: Math.max(320, this.drag.box.w + dx),
							h: Math.max(220, this.drag.box.h + dy),
						};
			const w = Math.max(320, Math.min(next.w, maxW > 0 ? maxW - 16 : next.w));
			const h = Math.max(220, Math.min(next.h, maxH > 0 ? maxH - 16 : next.h));
			const x = Math.max(0, Math.min(next.x, maxW > 0 ? maxW - w : next.x));
			const y = Math.max(0, Math.min(next.y, maxH > 0 ? maxH - h : next.y));
			this.drag = null;
			cleanup();
			void this.options.ctx.workspace
				.apply({
					op: "setPlacement",
					id: this.options.editorId,
					box: { x, y, w, h },
				})
				.then(() => this.reapply())
				.catch(() => undefined);
		};
		const cleanup = () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", up);
			this.hideDockPreview();
		};
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", up);
	}

	setActive(active: boolean): void {
		this.element.classList.toggle("is-active", active);
	}

	bringToFront(): void {
		// 不搬 DOM：pointerdown 时移动元素会吞掉按钮的 click。
		this.element.style.zIndex = String(++floatZ);
	}

	dispose(): void {
		this.options.pool.detach(this.options.editorId);
		for (const dispose of this.disposers.splice(0)) dispose();
		this.hideDockPreview();
		this.element.remove();
	}
}
