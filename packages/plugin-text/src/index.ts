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
];

export async function apply(ctx: Context): Promise<void> {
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
