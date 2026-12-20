import { bundle } from "@skein/bundle-default";
import { type BootedApp, boot } from "@skein/host";
import {
	type MemoryFsHost,
	type MemoryStoreHost,
	memoryFs,
	memoryStore,
} from "@skein/host/dev";
import type { Box, Node } from "@skein/protocol";
import { afterEach, describe, expect, it } from "vitest";

interface Harness {
	app: BootedApp;
	fs: MemoryFsHost;
	store: MemoryStoreHost;
	dom: HTMLElement;
}

let harness: Harness | null = null;

async function bootUi(seed: Record<string, string> = {}): Promise<Harness> {
	const fs = memoryFs(seed);
	const store = memoryStore();
	const app = await boot({ host: { fs, store }, bundle });
	await app.ctx.workspace.flush();
	const dom = document.createElement("div");
	Object.defineProperty(dom, "clientWidth", {
		configurable: true,
		value: 1280,
	});
	Object.defineProperty(dom, "clientHeight", {
		configurable: true,
		value: 800,
	});
	document.body.appendChild(dom);
	app.ctx.ui.mount(dom);
	harness = { app, fs, store, dom };
	return harness;
}

async function waitFor(check: () => boolean, timeoutMs = 3000): Promise<void> {
	const started = Date.now();
	while (!check()) {
		if (Date.now() - started > timeoutMs) throw new Error("等待超时");
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}

const noteNodes = (app: BootedApp): Node[] =>
	Object.values(app.ctx.workspace.doc().nodes).filter(
		(node) => node.type === "note",
	);

const run = (app: BootedApp, name: string, args?: unknown): Promise<void> =>
	app.ctx.commands.run({
		plugin: "organize",
		name,
		...(args === undefined ? {} : { args }),
	});

const parentOf = (app: BootedApp, id: string): Node | undefined =>
	Object.values(app.ctx.workspace.doc().nodes).find((node) =>
		node.children?.includes(id),
	);

afterEach(async () => {
	harness?.dom.remove();
	await harness?.app.dispose();
	harness = null;
	document.body.replaceChildren();
});

describe("非破坏性视图", () => {
	it("画布 ↔ 列表只换投影：不改文档、形态与相机；视图选择放 Meta", async () => {
		const h = await bootUi({
			"notes/a.md": "# A\n正文 A\n",
			"notes/b.md": "# B\n正文 B\n",
		});
		const app = h.app;
		await waitFor(() => document.querySelectorAll(".skein-card").length === 2);
		app.ctx.ui.camera("root").set({ x: -80, y: 36, zoom: 1.25 });
		const before = JSON.stringify(app.ctx.workspace.doc());

		await run(app, "view", { view: "list" });
		await waitFor(
			() => document.querySelectorAll(".skein-note-row").length === 2,
		);
		expect(app.ctx.ui.view()).toBe("list");
		expect(
			document.querySelector(".skein-root")?.getAttribute("data-role"),
		).toBe("list");
		expect(document.querySelectorAll(".skein-card")).toHaveLength(0);
		expect(document.querySelectorAll(".skein-row-action")).toHaveLength(2);
		expect(JSON.stringify(app.ctx.workspace.doc())).toBe(before);
		expect(app.ctx.ui.camera("root").x).toBe(-80);
		expect(app.ctx.ui.camera("root").y).toBe(36);
		expect(app.ctx.ui.camera("root").zoom).toBe(1.25);

		// 文档重绘不能让列表跳回顶部。
		const listRoot = document.querySelector<HTMLElement>(".skein-root")!;
		listRoot.scrollTop = 40;
		app.ctx.ui.invalidate();
		expect(document.querySelector<HTMLElement>(".skein-root")?.scrollTop).toBe(
			40,
		);

		// 点行是打开，不是新建 / 拖拽。
		document
			.querySelector<HTMLElement>(".skein-note-row .skein-row-title")
			?.dispatchEvent(
				new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
			);
		await waitFor(() => document.querySelector(".skein-editor") !== null);
		await app.ctx.commands.run({ plugin: "text", name: "close-editor" });
		await waitFor(() => document.querySelector(".skein-editor") === null);

		await app.ctx.ui.flushViewState();
		expect(h.store.dump("ui").viewstate).toMatchObject({ view: "list" });

		await run(app, "view", { view: "canvas" });
		await waitFor(() => document.querySelectorAll(".skein-card").length === 2);
		expect(app.ctx.ui.view()).toBe("canvas");
		expect(app.ctx.ui.camera("root").x).toBe(-80);
		expect(app.ctx.ui.camera("root").y).toBe(36);
		expect(app.ctx.ui.camera("root").zoom).toBe(1.25);
		expect(JSON.stringify(app.ctx.workspace.doc())).toBe(before);
	});

	it("列表包含收纳槽里的节点、连接短语与 block 的紧凑角色", async () => {
		const h = await bootUi({
			"notes/a.md": "# A\n正文\n",
			"notes/b.md": "# B\n",
		});
		const app = h.app;
		const notes = noteNodes(app);
		const link: Node = {
			id: "link-demo",
			type: "link",
			label: "包含",
			placement: { x: 400, y: 100, w: 120, h: 34 },
		};
		await app.ctx.workspace.apply({ op: "place", node: link, parent: "root" });
		await app.ctx.workspace.apply({
			op: "move",
			id: notes[0]!.id,
			parent: "dock-main",
		});
		await app.ctx.workspace.apply({
			op: "place",
			node: {
				id: "block-demo",
				type: "block",
				ref: {
					type: "block",
					id: notes[1]!.ref && "id" in notes[1]!.ref ? notes[1]!.ref.id : "",
					locator: { heading: "", index: 0, hash: "x" },
				},
				placement: { x: 400, y: 180, w: 240, h: 120 },
			},
			parent: "root",
		});
		await run(app, "view", { view: "list" });
		await waitFor(
			() => document.querySelectorAll(".skein-note-row").length === 2,
		);
		expect(document.querySelectorAll(".skein-link-row")).toHaveLength(1);
		// block 的 locator 无效也仍是一个可辨认的行，不会把列表打断。
		expect(document.querySelectorAll(".skein-row")).toHaveLength(4);
		expect(
			document.querySelector('.skein-note-row[data-stowed="true"]'),
		).not.toBeNull();

		await run(app, "view", { view: "canvas" });
		await waitFor(() => document.querySelectorAll(".skein-card").length === 1);
		expect(document.querySelectorAll(".skein-shortcut")).toHaveLength(1);
		expect(document.querySelectorAll(".skein-link-node")).toHaveLength(1);
	});
});

describe("收纳与取出", () => {
	it("收纳保留 placement 与形态；再取出回画布，仍不改 md", async () => {
		const h = await bootUi({
			"notes/a.md": "# A\n正文\n",
			"notes/b.md": "# B\n",
		});
		const app = h.app;
		const note = noteNodes(app)[0]!;
		const noteId = note.ref && "id" in note.ref ? note.ref.id : "";
		await app.ctx.commands.run({
			plugin: "text",
			name: "form",
			args: { id: noteId, form: "sticky" },
		});
		const before = JSON.parse(
			JSON.stringify(app.ctx.workspace.doc().nodes[note.id]),
		);
		await run(app, "view", { view: "list" });
		await waitFor(
			() => document.querySelectorAll(".skein-note-row").length === 2,
		);

		const row = (): HTMLElement => {
			const found = [
				...document.querySelectorAll<HTMLElement>(".skein-note-row"),
			].find((candidate) => candidate.dataset.noteId === noteId);
			if (!found) throw new Error("找不到笔记行");
			return found;
		};
		row().querySelector<HTMLButtonElement>(".skein-row-action")!.click();
		await waitFor(() => row().dataset.stowed === "true");
		expect(parentOf(app, note.id)?.type).toBe("dock");
		expect(app.ctx.workspace.doc().nodes[note.id]?.placement).toEqual(
			before.placement,
		);
		expect(app.ctx.workspace.doc().nodes[note.id]?.state).toEqual(before.state);

		row().querySelector<HTMLButtonElement>(".skein-row-action")!.click();
		await waitFor(() => row().dataset.stowed === "false");
		expect(app.ctx.workspace.doc().nodes.root?.children).toContain(note.id);
		expect(app.ctx.workspace.doc().nodes[note.id]?.state).toEqual(before.state);
		// 没有在叠放位置挤进别的卡片；位置保持在画布坐标里。
		expect(app.ctx.workspace.doc().nodes[note.id]?.placement).toBeDefined();
		expect(h.fs.snapshot()["notes/a.md"]).toBe("# A\n正文\n");
	});

	it("连接短语也能收进槽并以紧凑角色出现", async () => {
		const h = await bootUi({ "notes/a.md": "# A\n" });
		const app = h.app;
		await app.ctx.workspace.apply({
			op: "place",
			node: {
				id: "link-one",
				type: "link",
				label: "导致",
				placement: { x: 400, y: 100, w: 100, h: 34 },
			},
			parent: "root",
		});
		await run(app, "stow", { id: "link-one" });
		expect(parentOf(app, "link-one")?.type).toBe("dock");
		expect(document.querySelector(".skein-link-shortcut")).not.toBeNull();
		await run(app, "unstow", { id: "link-one" });
		expect(app.ctx.workspace.doc().nodes.root?.children).toContain("link-one");
		expect(document.querySelector(".skein-link-node")).not.toBeNull();
	});
});

describe("显式整理", () => {
	it("按阅读顺序重排、不重叠，且一次撤销恢复全部位置", async () => {
		const h = await bootUi({
			"notes/a.md": "# A\n",
			"notes/b.md": "# B\n",
			"notes/c.md": "# C\n",
		});
		const app = h.app;
		const notes = noteNodes(app);
		// 故意打乱；按 y 再 x 的阅读顺序应当是 c、b、a。
		const starts = [
			{ id: notes[0]!.id, x: 300, y: 300 },
			{ id: notes[1]!.id, x: 100, y: 200 },
			{ id: notes[2]!.id, x: 200, y: 100 },
		];
		for (const start of starts) {
			await app.ctx.workspace.apply({
				op: "setPlacement",
				id: start.id,
				box: { x: start.x, y: start.y, w: 240, h: 150 },
			});
		}
		const before = new Map<string, Box>(
			notes.map((note) => [
				note.id,
				app.ctx.workspace.doc().nodes[note.id]!.placement as Box,
			]),
		);
		const dockBefore = {
			...(app.ctx.workspace.doc().nodes["dock-main"]!.placement as Box),
		};

		await run(app, "arrange");
		const arranged = noteNodes(app).map((note) => ({
			id: note.id,
			box: app.ctx.workspace.doc().nodes[note.id]!.placement as Box,
		}));
		const byY = (id: string): number =>
			arranged.find((entry) => entry.id === id)!.box.y;
		const byX = (id: string): number =>
			arranged.find((entry) => entry.id === id)!.box.x;
		expect(byY(notes[2]!.id)).toBeLessThanOrEqual(byY(notes[1]!.id));
		expect(byY(notes[1]!.id)).toBeLessThanOrEqual(byY(notes[0]!.id));
		// 三张卡片都能进第一行时，x 顺序也沿用原阅读顺序。
		expect(byX(notes[2]!.id)).toBeLessThan(byX(notes[1]!.id));
		expect(byX(notes[1]!.id)).toBeLessThan(byX(notes[0]!.id));
		expect(app.ctx.workspace.doc().nodes["dock-main"]?.placement).toEqual(
			dockBefore,
		);
		for (let i = 0; i < arranged.length; i += 1) {
			for (let j = i + 1; j < arranged.length; j += 1) {
				const a = arranged[i]!.box;
				const b = arranged[j]!.box;
				const overlap =
					a.x < b.x + b.w &&
					a.x + a.w > b.x &&
					a.y < b.y + b.h &&
					a.y + a.h > b.y;
				expect(overlap).toBe(false);
			}
		}

		await run(app, "undo");
		for (const note of notes) {
			expect(app.ctx.workspace.doc().nodes[note.id]?.placement).toEqual(
				before.get(note.id),
			);
		}
	});
});
