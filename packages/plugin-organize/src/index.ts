import type {
	Box,
	Commands,
	Meta,
	Node,
	Screen,
	ScreenOverlay,
	UI,
	Workspace,
	WorldView,
} from "@skein/protocol";
import type { Context } from "cordis";

/** 整理前后的位置快照；只在 Meta，不写进 vault。 */
const UNDO_KEY = "organize.undo";
const STYLE_ID = "skein-organize-style";
const GAP = 24;
const ORIGIN = 48;
const COLLISION_GAP = 16;

const CSS = `
.skein-organize-backdrop { display: block; padding: 0; background: transparent;
  backdrop-filter: none; -webkit-backdrop-filter: none; }
.skein-organize-panel { position: absolute; top: 58px; right: 14px; width: min(304px, calc(100vw - 28px));
  max-height: calc(100vh - 76px); overflow: auto; box-sizing: border-box; padding: 14px;
  color: var(--skein-text); background: var(--skein-bg-secondary); border: 1px solid var(--skein-border-strong);
  border-radius: var(--skein-radius-l); box-shadow: var(--skein-shadow-3);
  font: var(--skein-ui-size)/1.45 var(--skein-font-ui); }
.skein-organize-panel:focus { outline: none; }
.skein-organize-head { display: flex; align-items: center; justify-content: space-between; gap: 12px;
  margin-bottom: 10px; }
.skein-organize-head h2 { margin: 0; font-size: 14px; font-weight: 650; letter-spacing: -.01em; }
.skein-organize-close { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px;
  color: var(--skein-text-faint); background: transparent; border: 0; border-radius: var(--skein-radius-s);
  font: 12px/1 var(--skein-font-ui); cursor: pointer; }
.skein-organize-close:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-organize-label { margin: 12px 0 6px; color: var(--skein-text-faint); font-size: 10.5px; font-weight: 600;
  letter-spacing: .06em; }
.skein-organize-label:first-of-type { margin-top: 0; }
.skein-organize-segment { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 3px;
  background: var(--skein-bg-alt); border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m); }
.skein-organize-segment button { display: flex; align-items: center; justify-content: center; gap: 6px;
  height: 30px; color: var(--skein-text-muted); background: transparent; border: 1px solid transparent;
  border-radius: var(--skein-radius-s); font: 12px/1 var(--skein-font-ui); cursor: pointer; }
.skein-organize-segment button:hover { color: var(--skein-text); background: var(--skein-bg-hover); }
.skein-organize-segment button.is-active { color: var(--skein-text); background: var(--skein-bg-secondary);
  border-color: var(--skein-border); box-shadow: var(--skein-shadow-1); }
.skein-organize-segment button:focus-visible { outline: 2px solid var(--skein-accent); outline-offset: -2px; }
.skein-organize-desc { margin: 7px 0 0; color: var(--skein-text-muted); font-size: 11.5px; line-height: 1.5; }
.skein-organize-action { display: flex; align-items: center; justify-content: space-between; gap: 10px;
  width: 100%; box-sizing: border-box; padding: 8px 10px; color: var(--skein-text);
  background: var(--skein-bg-alt); border: 1px solid var(--skein-border); border-radius: var(--skein-radius-m);
  font: 12px/1.3 var(--skein-font-ui); text-align: left; cursor: pointer; }
.skein-organize-action + .skein-organize-action { margin-top: 5px; }
.skein-organize-action:hover { border-color: var(--skein-border-strong); background: var(--skein-bg-hover); }
.skein-organize-action:focus-visible { outline: 2px solid var(--skein-accent); outline-offset: 1px; }
.skein-organize-action:disabled { opacity: .45; cursor: default; }
.skein-organize-action small { flex: none; color: var(--skein-text-faint); font-size: 10.5px; }
.skein-organize-action[hidden] { display: none; }
.skein-organize-hint { margin: 12px 0 0; padding-top: 10px; color: var(--skein-text-faint);
  border-top: 1px solid var(--skein-border); font-size: 11px; line-height: 1.55; }
@media (max-width: 560px) {
  .skein-organize-panel { top: 52px; right: 8px; width: calc(100vw - 16px); }
}
@media (prefers-reduced-motion: reduce) {
  .skein-organize-panel { scroll-behavior: auto; }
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

const asRecord = (value: unknown): Record<string, unknown> =>
	typeof value === "object" && value !== null
		? (value as Record<string, unknown>)
		: {};

const asString = (value: unknown): string | undefined =>
	typeof value === "string" && value ? value : undefined;

const randomId = (): string => globalThis.crypto.randomUUID().slice(0, 8);

interface UndoRecord {
	placements: Record<string, Box | null>;
}

interface Candidate {
	id: string;
	node: Node;
	w: number;
	h: number;
	previous: Box | null;
	orderX: number;
	orderY: number;
}

const intersects = (a: Box, b: Box): boolean =>
	a.x < b.x + b.w + COLLISION_GAP &&
	a.x + a.w + COLLISION_GAP > b.x &&
	a.y < b.y + b.h + COLLISION_GAP &&
	a.y + a.h + COLLISION_GAP > b.y;

const copyBox = (box: Box): Box => ({ x: box.x, y: box.y, w: box.w, h: box.h });

const defaultSize = (node: Node): { w: number; h: number } => {
	if (node.type === "note") return { w: 240, h: 150 };
	if (node.type === "block") return { w: 240, h: 120 };
	if (node.type === "link") {
		const length = node.label?.length ?? 0;
		return { w: Math.min(320, Math.max(96, length * 14 + 60)), h: 34 };
	}
	if (node.type === "command") return { w: 150, h: 40 };
	return { w: 240, h: 150 };
};

const parentOf = (nodes: Record<string, Node>, id: string): Node | undefined =>
	Object.values(nodes).find((node) => node.children?.includes(id));

const isCollectable = (node: Node): boolean =>
	node.children === undefined &&
	(node.ref !== undefined || node.label !== undefined);

/** 顺序沿用用户当前阅读顺序，不把「整理」变成重新排序。 */
const sortCandidates = (items: Candidate[]): Candidate[] =>
	items.sort((a, b) => {
		if (a.orderY !== b.orderY) return a.orderY - b.orderY;
		if (a.orderX !== b.orderX) return a.orderX - b.orderX;
		return a.id.localeCompare(b.id);
	});

class Organizer {
	private overlay: ScreenOverlay | null = null;
	private panel: HTMLElement | null = null;
	private viewButtons = new Map<WorldView, HTMLButtonElement>();
	private viewDesc: HTMLElement | null = null;
	private arrangeButton: HTMLButtonElement | null = null;
	private arrangeMeta: HTMLElement | null = null;
	private undoButton: HTMLButtonElement | null = null;

	constructor(
		private readonly ctx: Context,
		private readonly ui: UI,
		private readonly workspace: Workspace,
		private readonly screen: Screen,
		private readonly meta: Meta,
	) {}

	openPanel(): void {
		if (this.panel) {
			this.viewButtons.get(this.ui.view())?.focus();
			return;
		}
		injectStyle();
		const overlay = this.screen.overlay({
			label: "视图与整理",
			className: "skein-organize-backdrop",
			closeOnBackdrop: true,
			onClose: () => {
				if (this.overlay === overlay) {
					this.overlay = null;
					this.panel = null;
					this.viewButtons.clear();
				}
			},
		});
		this.overlay = overlay;
		overlay.element.dataset.organize = "";

		const panel = document.createElement("section");
		panel.className = "skein-organize-panel";
		panel.tabIndex = -1;
		panel.setAttribute("role", "dialog");
		panel.setAttribute("aria-label", "视图与整理");
		panel.dataset.organizePanel = "";
		panel.addEventListener("keydown", (event) => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			this.closePanel();
		});
		this.panel = panel;

		const head = document.createElement("header");
		head.className = "skein-organize-head";
		const title = document.createElement("h2");
		title.textContent = "视图与整理";
		const close = document.createElement("button");
		close.type = "button";
		close.className = "skein-organize-close";
		close.textContent = "✕";
		close.title = "关闭";
		close.setAttribute("aria-label", "关闭");
		close.addEventListener("click", () => this.closePanel());
		head.append(title, close);

		const viewLabel = document.createElement("div");
		viewLabel.className = "skein-organize-label";
		viewLabel.textContent = "视图";
		const segment = document.createElement("div");
		segment.className = "skein-organize-segment";
		segment.setAttribute("role", "group");
		segment.setAttribute("aria-label", "工作区视图");
		for (const view of ["canvas", "list"] as const) {
			const button = document.createElement("button");
			button.type = "button";
			button.dataset.view = view;
			const glyph = document.createElement("span");
			glyph.textContent = view === "canvas" ? "▦" : "☰";
			glyph.setAttribute("aria-hidden", "true");
			const label = document.createElement("span");
			label.textContent = view === "canvas" ? "画布" : "列表";
			button.setAttribute("aria-label", label.textContent);
			button.append(glyph, label);
			button.addEventListener("click", () => this.switchView(view));
			segment.append(button);
			this.viewButtons.set(view, button);
		}
		const viewDesc = document.createElement("p");
		viewDesc.className = "skein-organize-desc";
		this.viewDesc = viewDesc;

		const arrangeLabel = document.createElement("div");
		arrangeLabel.className = "skein-organize-label";
		arrangeLabel.textContent = "整理";
		const arrange = document.createElement("button");
		arrange.type = "button";
		arrange.className = "skein-organize-action";
		arrange.dataset.organizeArrange = "";
		const arrangeCopy = document.createElement("span");
		arrangeCopy.textContent = "整理画布";
		const arrangeMeta = document.createElement("small");
		this.arrangeButton = arrange;
		this.arrangeMeta = arrangeMeta;
		arrange.append(arrangeCopy, arrangeMeta);
		arrange.addEventListener("click", () => {
			void this.arrange()
				.then(() => this.refresh())
				.catch((error: unknown) => {
					this.ctx.logger.warn("整理画布失败", error);
					this.screen.toast("整理失败，请看控制台");
				});
		});
		const undo = document.createElement("button");
		undo.type = "button";
		undo.className = "skein-organize-action";
		undo.dataset.organizeUndo = "";
		undo.textContent = "撤销上次整理";
		undo.hidden = true;
		undo.addEventListener("click", () => {
			void this.undo()
				.then(() => this.refresh())
				.catch((error: unknown) => {
					this.ctx.logger.warn("撤销整理失败", error);
					this.screen.toast("撤销失败，请看控制台");
				});
		});
		this.undoButton = undo;
		const hint = document.createElement("p");
		hint.className = "skein-organize-hint";
		hint.textContent =
			"列表行悬停可收纳 / 取出；画布上把卡片拖进左上角收纳槽。整理只改位置，不改内容。";

		panel.append(
			head,
			viewLabel,
			segment,
			viewDesc,
			arrangeLabel,
			arrange,
			undo,
			hint,
		);
		overlay.element.append(panel);
		this.refresh();
		panel.focus();
	}

	closePanel(): void {
		const overlay = this.overlay;
		this.overlay = null;
		this.panel = null;
		this.viewButtons.clear();
		overlay?.close();
	}

	private switchView(view: WorldView): void {
		this.ui.setView(view);
		this.closePanel();
	}

	private async refresh(): Promise<void> {
		const panel = this.panel;
		if (!panel) return;
		const view = this.ui.view();
		for (const [id, button] of this.viewButtons) {
			const active = id === view;
			button.classList.toggle("is-active", active);
			button.setAttribute("aria-pressed", String(active));
		}
		if (this.viewDesc) {
			this.viewDesc.textContent =
				view === "canvas"
					? "自由位置、连接与七种卡片形态。"
					: "单列扫读；位置和形态保持不动，可逐行收纳。";
		}
		const count = this.arrangeCount();
		if (this.arrangeMeta)
			this.arrangeMeta.textContent =
				count > 0 ? `${count} 个节点` : "暂无可整理节点";
		if (this.arrangeButton) this.arrangeButton.disabled = count === 0;
		const undo = await this.meta
			.get<UndoRecord>(UNDO_KEY)
			.catch(() => undefined);
		if (this.undoButton) this.undoButton.hidden = !undo;
	}

	private arrangeCount(): number {
		const doc = this.workspace.doc();
		const root = doc.nodes[doc.root];
		if (!root?.children) return 0;
		return root.children.filter((id) => {
			const node = doc.nodes[id];
			return (
				node !== undefined && node.type !== "dock" && node.type !== "toolbar"
			);
		}).length;
	}

	private arrangeScope(): Candidate[] {
		const doc = this.workspace.doc();
		const root = doc.nodes[doc.root];
		const items: Candidate[] = [];
		let order = 0;
		for (const id of root?.children ?? []) {
			const node = doc.nodes[id];
			if (!node || node.type === "dock" || node.type === "toolbar") continue;
			const size = node.placement
				? { w: node.placement.w, h: node.placement.h }
				: defaultSize(node);
			items.push({
				id,
				node,
				w: size.w,
				h: size.h,
				previous: node.placement ? copyBox(node.placement) : null,
				orderX: node.placement?.x ?? Number.MAX_SAFE_INTEGER,
				orderY: node.placement?.y ?? Number.MAX_SAFE_INTEGER + order,
			});
			order += 1;
		}
		return sortCandidates(items);
	}

	private viewportWidth(): number {
		const doc = this.workspace.doc();
		try {
			const box = this.ui.box(doc.root);
			const camera = this.ui.camera(doc.root);
			const zoom = camera.zoom > 0.1 ? camera.zoom : 0.1;
			if (box.w > 0) return box.w / zoom;
		} catch {
			// 列表 / 未挂载时回退到常见桌面宽度；整理仍然可用。
		}
		return 1280;
	}

	async arrange(): Promise<number> {
		const doc = this.workspace.doc();
		const root = doc.nodes[doc.root];
		const items = this.arrangeScope();
		if (!root || items.length === 0) {
			this.screen.toast("没有可整理的节点");
			return 0;
		}
		const reserved = (root.children ?? [])
			.map((id) => doc.nodes[id])
			.filter(
				(node): node is Node =>
					node?.placement !== undefined &&
					node.type !== "toolbar" &&
					!items.some((item) => item.id === node.id),
			)
			.map((node) => node.placement as Box);

		let top = ORIGIN;
		for (const box of reserved) {
			if (box.y < 160) top = Math.max(top, box.y + box.h + GAP);
		}
		const visible = Math.max(
			640,
			Math.min(2000, this.viewportWidth() - ORIGIN * 2),
		);
		const right = ORIGIN + visible;
		const proposals: Array<{ id: string; box: Box }> = [];
		let x = ORIGIN;
		let y = top;
		let rowHeight = 0;

		for (const item of items) {
			if (x > ORIGIN && x + item.w > right) {
				x = ORIGIN;
				y += rowHeight + GAP;
				rowHeight = 0;
			}
			// 避开没有参与整理的节点（收纳槽、手动固定的容器等）。
			for (let guard = 0; guard < 24; guard += 1) {
				const box: Box = { x, y, w: item.w, h: item.h };
				const hit = reserved.find((candidate) => intersects(box, candidate));
				if (!hit) break;
				const after = hit.x + hit.w + COLLISION_GAP;
				if (after + item.w <= right) {
					x = after;
				} else {
					x = ORIGIN;
					y = Math.max(y + rowHeight + GAP, hit.y + hit.h + GAP);
					rowHeight = 0;
				}
				if (x > ORIGIN && x + item.w > right) {
					x = ORIGIN;
					y += rowHeight + GAP;
					rowHeight = 0;
				}
			}
			const box = item.previous
				? { ...item.previous, x, y }
				: { x, y, w: item.w, h: item.h };
			proposals.push({ id: item.id, box });
			x += item.w + GAP;
			rowHeight = Math.max(rowHeight, item.h);
		}

		const changed = proposals.filter((proposal) => {
			const before = doc.nodes[proposal.id]?.placement;
			return (
				!before ||
				before.x !== proposal.box.x ||
				before.y !== proposal.box.y ||
				before.w !== proposal.box.w ||
				before.h !== proposal.box.h
			);
		});
		if (changed.length === 0) {
			this.screen.toast("画布已经整齐");
			return 0;
		}

		const placements: Record<string, Box | null> = {};
		for (const proposal of proposals) {
			const node = doc.nodes[proposal.id];
			placements[proposal.id] = node?.placement
				? copyBox(node.placement)
				: null;
		}
		await this.meta.set<UndoRecord>(UNDO_KEY, { placements });
		for (const proposal of changed) {
			const before = doc.nodes[proposal.id]?.placement;
			const box = before
				? { x: proposal.box.x, y: proposal.box.y }
				: proposal.box;
			await this.workspace.apply({
				op: "setPlacement",
				id: proposal.id,
				box,
			});
		}
		this.screen.toast(
			this.ui.view() === "list"
				? `已整理 ${changed.length} 个节点；切回画布查看`
				: `已整理 ${changed.length} 个节点`,
		);
		return changed.length;
	}

	async undo(): Promise<void> {
		const undo = await this.meta
			.get<UndoRecord>(UNDO_KEY)
			.catch(() => undefined);
		if (!undo) {
			this.screen.toast("没有可撤销的整理");
			return;
		}
		const doc = this.workspace.doc();
		for (const [id, box] of Object.entries(undo.placements)) {
			if (!doc.nodes[id]) continue;
			await this.workspace.apply({
				op: "setPlacement",
				id,
				box: box === null ? null : copyBox(box),
			});
		}
		await this.meta.delete(UNDO_KEY);
		this.screen.toast("已恢复整理前的位置");
	}

	async stow(id: string): Promise<void> {
		const doc = this.workspace.doc();
		const node = doc.nodes[id];
		if (!node) throw new Error(`节点不存在：${id}`);
		if (!isCollectable(node)) {
			throw new Error("容器不能直接收纳，先收纳里面的内容节点");
		}
		const parent = parentOf(doc.nodes, id);
		if (parent?.type === "dock") return;
		let dock = Object.values(doc.nodes).find(
			(candidate) => candidate.type === "dock",
		);
		if (!dock) {
			const nodeId = `dock-${randomId()}`;
			dock = {
				id: nodeId,
				type: "dock",
				children: [],
				placement: { x: 24, y: 24, w: 760, h: 56 },
			};
			await this.workspace.apply({
				op: "place",
				node: dock,
				parent: doc.root,
			});
		}
		await this.workspace.apply({ op: "move", id, parent: dock.id });
	}

	async unstow(id: string): Promise<void> {
		const doc = this.workspace.doc();
		const node = doc.nodes[id];
		if (!node) throw new Error(`节点不存在：${id}`);
		const parent = parentOf(doc.nodes, id);
		if (parent?.type !== "dock") return;
		const root = doc.nodes[doc.root];
		if (!root) return;
		const size = node.placement
			? { w: node.placement.w, h: node.placement.h }
			: defaultSize(node);
		const occupied = (root.children ?? [])
			.map((childId) => doc.nodes[childId]?.placement)
			.filter((box): box is Box => box !== undefined);
		const start = node.placement
			? { x: node.placement.x, y: node.placement.y }
			: { x: ORIGIN, y: ORIGIN };
		let spot: Box | null =
			node.placement &&
			!occupied.some((box) => intersects(node.placement as Box, box))
				? copyBox(node.placement)
				: null;
		for (let step = 1; !spot && step <= 96; step += 1) {
			const angle = step * 0.9;
			const radius = 48 * Math.sqrt(step);
			const candidate: Box = {
				x: Math.round(start.x + Math.cos(angle) * radius),
				y: Math.round(start.y + Math.sin(angle) * radius),
				w: size.w,
				h: size.h,
			};
			if (candidate.x < 0 || candidate.y < 0) continue;
			if (occupied.some((box) => intersects(candidate, box))) continue;
			spot = candidate;
		}
		const box = spot ?? {
			x: Math.max(ORIGIN, start.x),
			y: Math.max(ORIGIN, start.y),
			w: size.w,
			h: size.h,
		};
		await this.workspace.apply({
			op: "move",
			id,
			parent: doc.root,
			placement: box,
		});
	}
}

export const name = "organize";

export const inject = ["ui", "workspace", "commands", "screen", "meta"];

export function apply(ctx: Context): void {
	injectStyle();
	const organizer = new Organizer(
		ctx,
		ctx.ui,
		ctx.workspace,
		ctx.screen,
		ctx.meta,
	);
	const commands: Commands = ctx.commands;

	commands.register(
		{ plugin: "organize", name: "open" },
		() => organizer.openPanel(),
		{
			label: "视图",
			icon: "▤",
			placement: "topbar",
			order: 12,
			description: "切换画布 / 列表，整理画布",
		},
	);
	commands.register({ plugin: "organize", name: "view" }, (args) => {
		const view = asString(asRecord(args).view);
		if (view !== "canvas" && view !== "list") {
			throw new Error("organize.view 需要 view: canvas | list");
		}
		ctx.ui.setView(view);
	});
	commands.register({ plugin: "organize", name: "arrange" }, async () => {
		await organizer.arrange();
	});
	commands.register({ plugin: "organize", name: "undo" }, async () => {
		await organizer.undo();
	});
	commands.register({ plugin: "organize", name: "stow" }, async (args) => {
		const id = asString(asRecord(args).id);
		if (!id) throw new Error("organize.stow 需要 { id }");
		await organizer.stow(id);
	});
	commands.register({ plugin: "organize", name: "unstow" }, async (args) => {
		const id = asString(asRecord(args).id);
		if (!id) throw new Error("organize.unstow 需要 { id }");
		await organizer.unstow(id);
	});
	ctx.effect(() => () => organizer.closePanel());
}

export default { name, inject, apply };
