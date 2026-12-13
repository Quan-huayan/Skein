import type { Context } from "cordis";
import { ViewHost } from "./host.js";
import { ViewRegistryService } from "./views.js";
export type {
	ViewCreateContext,
	ViewDefinition,
	ViewHandle,
	ViewRegistry,
} from "./views.js";

export const name = "editor";
export const inject = [
	"notes",
	"ui",
	"screen",
	"workspace",
	"commands",
	"drag",
	"settings",
	"meta",
];

export async function apply(ctx: Context): Promise<void> {
	ctx.effect(() =>
		ctx.settings.section({
			id: "editor",
			title: "编辑器",
			items: [
				{
					key: "editor.mode",
					label: "默认视图",
					description: "编辑 = 源码；分栏 = 源码 + 预览；预览 = 阅读",
					kind: "select",
					default: "edit",
					options: [
						{ value: "edit", label: "编辑" },
						{ value: "split", label: "分栏" },
						{ value: "preview", label: "预览" },
					],
				},
				{
					key: "editor.preview",
					label: "打开笔记时默认显示预览",
					kind: "boolean",
					default: false,
				},
				{
					key: "editor.autosave",
					label: "停止输入后自动保存",
					description: "关闭后仍可用 Mod-S / 保存按钮；文件历史照常记录",
					kind: "boolean",
					default: true,
				},
			],
		}),
	);
	ctx.ui.registerItemType("editor", { supports: ["view"] });
	ctx.ui.registerRole("editor", "view", { render: () => undefined });
	const registry = new ViewRegistryService(ctx);
	const views = new ViewHost({
		ctx,
		text: ctx.notes,
		screen: ctx.screen,
		views: registry,
	});
	ctx.effect(() => () => {
		void views.dispose();
	});
}

export default { name, inject, apply };
