import type { Context } from "cordis";
import { TextService } from "./service.js";

export const name = "text";
export const inject = [
	"storage",
	"ui",
	"workspace",
	"commands",
	"index",
	"meta",
	"screen",
	"settings",
];

export async function apply(ctx: Context): Promise<void> {
	ctx.effect(() =>
		ctx.settings.section({
			id: "notes",
			title: "笔记",
			items: [
				{
					key: "note.defaultForm",
					label: "新笔记默认形态",
					description: "新建或首次铺开的笔记在画布上使用的形态；不会改写已有节点",
					kind: "select",
					default: "card",
					options: [
						{ value: "card", label: "卡片" },
						{ value: "compact", label: "紧凑" },
						{ value: "node", label: "概念节点" },
						{ value: "sticky", label: "便签" },
						{ value: "folder", label: "文件夹" },
						{ value: "preview", label: "预览" },
						{ value: "cover", label: "封面" },
					],
				},
			],
		}),
	);
	const service = new TextService(
		ctx,
		ctx.storage,
		ctx.ui,
		ctx.workspace,
		ctx.index,
		ctx.meta,
		ctx.screen,
	);
	await service.init();
	ctx.effect(() => () => service.dispose());
}

export type {
	Draft,
	NoteAssets,
	NoteDrafts,
	NoteHistoryVersion,
	NoteHost,
	NoteSaveOptions,
	NoteView,
	StoredAsset,
} from "./contract.js";
export type { BlockLocator, ParsedBlock } from "./domain/blocks.js";
export { parseBlocks, snippet } from "./domain/blocks.js";
export { hydrateMarkdown, renderMarkdown } from "./domain/markdown.js";
export type { NoteForm, NoteState } from "./service.js";
export {
	conceptNodeSize,
	NOTE_FORM_GLYPHS,
	NOTE_FORM_LABELS,
	NOTE_FORM_ORDER,
	NOTE_FORM_SIZES,
} from "./service.js";

export default { name, inject, apply };
