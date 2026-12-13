/**
 * screen 层的纯视图状态。
 *
 * 这里只认识 `WorkspaceDoc` / `Meta`，不认识 TextService、DOM、CodeMirror。
 * desk、editor、浮窗、active 状态都从 doc + meta 推导；写 meta 也只走这里。
 */
import type { EntityId, Meta, Node, WorkspaceDoc } from "@skein/protocol";

export const DEFAULT_DESK = { x: 840, y: 72, w: 576, h: 656 };

export const isEditor = (node: Node | undefined): node is Node =>
	node?.type === "editor";

/** screen 边缘停靠：左 / 右 / 下。顶部留给工具栏，不作为停靠边。 */
export type DockEdge = "left" | "right" | "bottom";

export interface DockState {
	edge: DockEdge;
	size: number;
}

export const DEFAULT_DOCK_SIZE = 360;
export const MIN_DOCK_SIZE = 260;

export const dockOf = (node: Node | undefined): DockState | undefined => {
	if (!node || node.type !== "desk") return undefined;
	const panel = node.state?.panel;
	if (typeof panel !== "object" || panel === null) return undefined;
	const dock = (panel as { dock?: unknown }).dock;
	if (typeof dock !== "object" || dock === null) return undefined;
	const edge = (dock as { edge?: unknown }).edge;
	const size = (dock as { size?: unknown }).size;
	if (edge !== "left" && edge !== "right" && edge !== "bottom") return undefined;
	if (typeof size !== "number" || !Number.isFinite(size)) return undefined;
	return { edge, size };
};

export const isDocked = (node: Node | undefined): boolean =>
	dockOf(node) !== undefined;
export const isDesk = (node: Node | undefined): node is Node =>
	node?.type === "desk";
export const isViewNode = (node: Node | undefined): boolean =>
	node !== undefined &&
	node.type !== "desk" &&
	node.type !== "split" &&
	node.type !== "pane";

export const noteIdOf = (node: Node): EntityId | null => {
	const ref = node.ref;
	if (!ref || !("type" in ref) || ref.type !== "note") return null;
	return ref.id;
};

export const rootOf = (doc: WorkspaceDoc): Node | undefined =>
	doc.screenRoot ? doc.nodes[doc.screenRoot] : undefined;

export const screenChildren = (doc: WorkspaceDoc): Node[] => {
	const root = rootOf(doc);
	if (!root?.children) return [];
	return root.children
		.map((id) => doc.nodes[id])
		.filter((node): node is Node => node !== undefined);
};

export const deskNodes = (doc: WorkspaceDoc): Node[] =>
	screenChildren(doc).filter(isDesk);
export const floatNodes = (doc: WorkspaceDoc): Node[] =>
	screenChildren(doc).filter(isEditor);

export const viewNodesFor = (doc: WorkspaceDoc, containerId: string): Node[] => {
	const container = doc.nodes[containerId];
	if (!container?.children) return [];
	return container.children
		.map((id) => doc.nodes[id])
		.filter((node): node is Node => node !== undefined && isViewNode(node));
};
export const editorNodesFor = viewNodesFor;

const viewsUnder = (doc: WorkspaceDoc, containerId: string): Node[] => {
	const container = doc.nodes[containerId];
	if (!container?.children) return [];
	return container.children.flatMap((id) => {
		const child = doc.nodes[id];
		if (!child) return [];
		if (isViewNode(child)) return [child];
		return viewsUnder(doc, child.id);
	});
};

export const allViewNodes = (doc: WorkspaceDoc): Node[] => [
	...deskNodes(doc).flatMap((desk) => viewsUnder(doc, desk.id)),
	...floatNodes(doc),
];

export const parentOf = (doc: WorkspaceDoc, id: string): Node | undefined =>
	Object.values(doc.nodes).find((node) => node.children?.includes(id));

export const deskNodeForContainer = (
	doc: WorkspaceDoc,
	id: string,
): Node | undefined => {
	let parent = parentOf(doc, id);
	while (parent && parent.type !== "desk") parent = parentOf(doc, parent.id);
	return isDesk(parent) ? parent : undefined;
};

export const deskNodeForEditor = (
	doc: WorkspaceDoc,
	editorId: string,
): Node | undefined => {
	let parent = parentOf(doc, editorId);
	while (parent && parent.type !== "desk") parent = parentOf(doc, parent.id);
	return isDesk(parent) ? parent : undefined;
};

export const editorNodeFor = (
	doc: WorkspaceDoc,
	noteId: EntityId,
): Node | undefined =>
	allViewNodes(doc).find((node) => noteIdOf(node) === noteId);

export const isFloating = (doc: WorkspaceDoc, editorId: string): boolean =>
	floatNodes(doc).some((node) => node.id === editorId);

export const deskNode = (doc: WorkspaceDoc): Node | undefined =>
	deskNodes(doc)[0];

export const paneNodesFor = (doc: WorkspaceDoc, splitId: string): Node[] => {
	const split = doc.nodes[splitId];
	if (split?.type !== "split" || !split.children) return [];
	return split.children
		.map((id) => doc.nodes[id])
		.filter((node): node is Node => node !== undefined && node.type === "pane");
};

/** 往 desk 里开新视图时，落到 split 的最后一个 pane；没有 split 就落 desk。 */
export const containerForOpen = (doc: WorkspaceDoc, deskId: string): string => {
	const desk = doc.nodes[deskId];
	if (desk?.type !== "desk" || !desk.children) return deskId;
	const split = desk.children
		.map((id) => doc.nodes[id])
		.find((node) => node?.type === "split");
	if (!split) return deskId;
	const panes = paneNodesFor(doc, split.id);
	return panes.at(-1)?.id ?? deskId;
};

export async function ensureDesk(
	workspace: { doc(): WorkspaceDoc; apply(op: unknown): Promise<void> },
	defaultPlacement = DEFAULT_DESK,
): Promise<Node> {
	const current = deskNode(workspace.doc());
	if (current) return current;
	const doc = workspace.doc();
	if (!doc.screenRoot) throw new Error("workspace 没有 screen 层");
	const node: Node = {
		id: `desk-${globalThis.crypto.randomUUID().slice(0, 8)}`,
		type: "desk",
		children: [],
		placement: { ...defaultPlacement },
	};
	await workspace.apply({ op: "place", node, parent: doc.screenRoot });
	return node;
}

export async function placeEditor(
	workspace: { doc(): WorkspaceDoc; apply(op: unknown): Promise<void> },
	deskId: string,
	noteId: EntityId,
): Promise<Node> {
	const base = `editor-${noteId}`;
	const id = workspace.doc().nodes[base]
		? `${base}-${globalThis.crypto.randomUUID().slice(0, 4)}`
		: base;
	const node: Node = {
		id,
		type: "editor",
		ref: { type: "note", id: noteId },
	};
	await workspace.apply({ op: "place", node, parent: deskId });
	return node;
}

const SCREEN_STATE = "screen.state";
const ACTIVE_DESK = "screen.activeDesk";

interface ScreenState {
	active?: Record<string, string>;
	activeFloat?: string;
}

const readState = async (meta: Meta): Promise<ScreenState> => {
	const stored = await meta
		.get<ScreenState>(SCREEN_STATE)
		.catch(() => undefined);
	return stored && typeof stored === "object" ? stored : {};
};

export async function activeEditor(
	meta: Meta,
	deskId: string,
): Promise<string | undefined> {
	const state = await readState(meta);
	return state.active?.[deskId];
}

export async function setActiveEditor(
	meta: Meta,
	deskId: string,
	nodeId: string | null,
): Promise<void> {
	const state = await readState(meta);
	const active = { ...(state.active ?? {}) };
	if (nodeId) active[deskId] = nodeId;
	else delete active[deskId];
	await meta.set(SCREEN_STATE, { ...state, active });
}

export async function activeFloat(meta: Meta): Promise<string | undefined> {
	const state = await readState(meta);
	return state.activeFloat;
}

export async function setActiveFloat(
	meta: Meta,
	nodeId: string | null,
): Promise<void> {
	const state = await readState(meta);
	if (nodeId) await meta.set(SCREEN_STATE, { ...state, activeFloat: nodeId });
	else {
		const { activeFloat: _removed, ...rest } = state;
		await meta.set(SCREEN_STATE, rest);
	}
}

export async function activeDesk(meta: Meta): Promise<string | undefined> {
	return meta.get<string>(ACTIVE_DESK).catch(() => undefined);
}

export async function setActiveDesk(
	meta: Meta,
	deskId: string | null,
): Promise<void> {
	await meta.set(ACTIVE_DESK, deskId);
}
