/**
 * Live Preview：光标在元素外时把源码换成 widget，光标进入就露出源码。
 *
 * 块级（code / math / quote / table / media / footnote）整块用 renderMarkdown
 * + hydrateMarkdown 渲染，与阅读视图共用同一套管线；行级负责标题、列表、
 * 任务、强调、行内公式、链接和脚注上标。所有 widget 的点击只把光标放回源码，
 * 不引入第二份文档。
 */

import {
	type EditorState,
	type Extension,
	RangeSetBuilder,
	StateField,
} from "@codemirror/state";
import {
	Decoration,
	type DecorationSet,
	EditorView,
	ViewPlugin,
	type ViewUpdate,
	WidgetType,
} from "@codemirror/view";
import type { NoteAssets } from "@skein/plugin-text/contract";
import { hydrateMarkdown, renderMarkdown } from "@skein/plugin-text/markdown";

export interface LivePreviewHooks {
	toggleTask?(line: number, checked: boolean): void;
	openWikilink?(target: string): void;
	openImage?(src: string): void;
	embed?(target: string, depth: number): Promise<string | null>;
	calloutFolded?(key: string): boolean | undefined;
	toggleCallout?(key: string, folded: boolean): void;
}

const STYLE_ID = "skein-live-preview-style";
const CSS = `
.cm-lp-task { display: inline-flex; align-items: center; justify-content: center; width: 17px; height: 17px;
  margin: 0 6px 0 0; vertical-align: -3px; }
.cm-lp-task input { width: 14px; height: 14px; margin: 0; accent-color: var(--skein-accent); cursor: pointer; }
.cm-lp-bullet { display: inline-block; width: 1.15em; color: var(--skein-text-faint);
  font-size: 1.05em; line-height: 1; text-align: center; user-select: none; }
.cm-lp-number { color: var(--skein-text-faint); }
.cm-lp-link { color: var(--skein-accent); }
.cm-lp-footnote { color: var(--skein-accent); font-size: .78em; vertical-align: super; line-height: 0; }
.cm-lp-math { display: inline-block; }
.cm-lp-block[data-block="code"] { font-family: var(--skein-font-mono); }
.cm-lp-block[data-block="code"] pre { border: 1px solid var(--skein-border); }
.cm-lp-block[data-block="quote"] .skein-md-callout { margin: 0; }
.cm-lp-block[data-block="media"] .skein-md-image { cursor: zoom-in; }
.cm-lp-image { display: block; margin: 10px 0; max-width: 100%; }
.cm-lp-image img { display: block; max-width: 100%; max-height: 460px; border-radius: var(--skein-radius-m);
  border: 1px solid var(--skein-border); cursor: zoom-in; }
.cm-lp-image[data-missing="true"] { padding: 10px 12px; border: 1px dashed var(--skein-danger);
  border-radius: var(--skein-radius-m); color: var(--skein-danger); font-size: 12px; }
.cm-lp-table { display: block; margin: 8px 0 14px; overflow-x: auto; }
.cm-lp-table table { border-collapse: collapse; width: 100%; font-size: .86em; }
.cm-lp-table th, .cm-lp-table td { border: 1px solid var(--skein-border); padding: 6px 9px; text-align: left; }
.cm-lp-table th { background: var(--skein-bg-secondary); font-weight: 600; }
.cm-lp-callout-line { box-shadow: inset 3px 0 0 var(--skein-accent); background: var(--skein-accent-soft); }
.cm-lp-callout-line[data-callout="warning"] { box-shadow: inset 3px 0 0 var(--skein-warning); }
.cm-lp-callout-line[data-callout="danger"], .cm-lp-callout-line[data-callout="error"] {
  box-shadow: inset 3px 0 0 var(--skein-danger); }
.cm-lp-h1, .cm-lp-h2, .cm-lp-h3, .cm-lp-h4, .cm-lp-h5, .cm-lp-h6 {
  font-weight: 650; color: var(--skein-text); letter-spacing: -.012em; }
.cm-line.cm-lp-h1 span, .cm-line.cm-lp-h2 span, .cm-line.cm-lp-h3 span,
.cm-line.cm-lp-h4 span, .cm-line.cm-lp-h5 span, .cm-line.cm-lp-h6 span {
  text-decoration: none; font-weight: inherit; }
.cm-lp-h1 { font-size: 1.8em; line-height: 1.35; padding: .25em 0 .1em; }
.cm-lp-h2 { font-size: 1.5em; line-height: 1.35; padding: .2em 0 .08em; }
.cm-lp-h3 { font-size: 1.25em; line-height: 1.4; padding: .15em 0 .05em; }
.cm-lp-h4 { font-size: 1.1em; }
.cm-lp-h5 { font-size: 1em; }
.cm-lp-h6 { font-size: .9em; color: var(--skein-text-muted); }
.cm-lp-marker { color: var(--skein-text-faint); font-size: .7em; font-weight: 400; opacity: .6; }
.cm-lp-strong { font-weight: 650; color: var(--skein-text); }
.cm-lp-em { font-style: italic; }
.cm-lp-del { color: var(--skein-text-faint); text-decoration: line-through; }
.cm-lp-code { font-family: var(--skein-font-mono); font-size: .88em;
  background: var(--skein-bg-secondary); border: 1px solid var(--skein-border);
  border-radius: 3px; padding: .05em .28em; color: var(--skein-text); }
.cm-lp-wikilink { color: var(--skein-accent); }
.cm-lp-quote-line { color: var(--skein-text-muted); box-shadow: inset 2px 0 0 var(--skein-border-strong);
  padding-left: 12px; }
.cm-lp-list-line { padding-left: 4px; }
.cm-lp-hr-line { color: var(--skein-text-faint); }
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

const blockObservers = new WeakMap<HTMLElement, ResizeObserver>();

const IMAGE_LINE = /^\s*!\[([^\]]*)\]\(([^)\s]+)\)\s*$/;
const EMBED_IMAGE_LINE = /^\s*!\[\[([^\]]+)\]\]\s*$/;
const TASK = /^(\s*[-*+]\s+)\[([ xX])\]/;
const TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/;

class TaskWidget extends WidgetType {
	constructor(
		readonly checked: boolean,
		readonly line: number,
	) {
		super();
	}

	override eq(other: TaskWidget): boolean {
		return other.checked === this.checked && other.line === this.line;
	}

	override toDOM(view: EditorView): HTMLElement {
		const wrap = document.createElement("span");
		wrap.className = "cm-lp-task";
		const input = document.createElement("input");
		input.type = "checkbox";
		input.checked = this.checked;
		input.setAttribute(
			"aria-label",
			this.checked ? "标记为未完成" : "标记为完成",
		);
		input.addEventListener("mousedown", (event) => event.stopPropagation());
		input.addEventListener("change", () => {
			const doc = view.state.doc;
			if (this.line >= doc.lines) return;
			const line = doc.line(this.line + 1);
			const match = TASK.exec(line.text);
			if (!match) return;
			const marker = line.from + (match[1]?.length ?? 0);
			view.dispatch({
				changes: {
					from: marker + 1,
					to: marker + 2,
					insert: input.checked ? "x" : " ",
				},
			});
		});
		wrap.append(input);
		return wrap;
	}

	override ignoreEvent(): boolean {
		return false;
	}
}

class BulletWidget extends WidgetType {
	override eq(): boolean {
		return true;
	}

	override toDOM(): HTMLElement {
		const span = document.createElement("span");
		span.className = "cm-lp-bullet";
		span.textContent = "•";
		span.setAttribute("aria-hidden", "true");
		return span;
	}

	override ignoreEvent(): boolean {
		return true;
	}
}

class MathWidget extends WidgetType {
	constructor(
		readonly tex: string,
		readonly display: boolean,
	) {
		super();
	}

	override eq(other: MathWidget): boolean {
		return other.tex === this.tex && other.display === this.display;
	}

	override toDOM(view: EditorView): HTMLElement {
		const root = document.createElement(this.display ? "div" : "span");
		root.className = "cm-lp-math";
		const element = document.createElement(this.display ? "div" : "span");
		element.className = `skein-md-math${this.display ? " skein-md-math-block" : ""}`;
		element.dataset.tex = this.tex;
		element.dataset.display = String(this.display);
		element.textContent = this.display ? `$$${this.tex}$$` : `$${this.tex}$`;
		root.append(element);
		void hydrateMarkdown(root, {})
			.then(() => view.requestMeasure())
			.catch(() => undefined);
		return root;
	}

	override ignoreEvent(): boolean {
		return false;
	}
}

class FootnoteWidget extends WidgetType {
	constructor(readonly label: string) {
		super();
	}

	override eq(other: FootnoteWidget): boolean {
		return other.label === this.label;
	}

	override toDOM(): HTMLElement {
		const span = document.createElement("sup");
		span.className = "cm-lp-footnote";
		span.textContent = this.label;
		return span;
	}

	override ignoreEvent(): boolean {
		return true;
	}
}

class MarkdownBlockWidget extends WidgetType {
	constructor(
		readonly source: string,
		readonly from: number,
		readonly to: number,
		readonly kind: string,
		readonly assets: NoteAssets,
		readonly hooks: LivePreviewHooks,
	) {
		super();
	}

	override eq(other: MarkdownBlockWidget): boolean {
		return (
			other.source === this.source &&
			other.from === this.from &&
			other.to === this.to &&
			other.kind === this.kind
		);
	}

	override toDOM(view: EditorView): HTMLElement {
		const wrap = document.createElement("div");
		wrap.className = "cm-lp-block skein-markdown";
		wrap.dataset.block = this.kind;
		// 表格需要自己的横向滚动容器；其它块不要套用行内元素的 class。
		if (this.kind === "table") wrap.classList.add("cm-lp-table");
		if (this.kind === "footnote") {
			const match = /^\s*\[\^([^\]]+)\]:\s*([\s\S]*)$/.exec(this.source);
			if (match) {
				const box = document.createElement("div");
				box.className = "skein-md-footnote-def";
				const label = document.createElement("span");
				label.className = "skein-md-footnote-label";
				label.textContent = match[1] ?? "";
				const body = document.createElement("div");
				body.className = "skein-md-footnote-body";
				body.innerHTML = renderMarkdown(match[2] ?? "");
				box.append(label, body);
				wrap.append(box);
			}
		} else {
			wrap.innerHTML = renderMarkdown(this.source);
		}
		const startLine = view.state.doc.lineAt(this.from).number - 1;
		for (const box of wrap.querySelectorAll<HTMLInputElement>(
			"input.skein-md-task",
		)) {
			const line = Number(box.dataset.line);
			if (Number.isFinite(line)) box.dataset.line = String(startLine + line);
		}
		const hydrate = hydrateMarkdown(wrap, {
			assetUrl: (src) => this.assets.url(src),
			...this.hooks,
		}).catch(() => undefined);
		const measure = (): void => view.requestMeasure();
		void hydrate.then(measure);
		if (typeof ResizeObserver !== "undefined") {
			const observer = new ResizeObserver(measure);
			observer.observe(wrap);
			blockObservers.set(wrap, observer);
		}
		wrap.addEventListener("mousedown", (event) => {
			const target = event.target as HTMLElement | null;
			if (
				target?.closest(
					"a, input, button, .skein-md-callout-head, .skein-md-wikilink",
				)
			)
				return;
			event.preventDefault();
			view.dispatch({
				selection: { anchor: Math.min(this.from, view.state.doc.length) },
				scrollIntoView: true,
			});
			view.focus();
		});
		return wrap;
	}

	override destroy(dom: HTMLElement): void {
		blockObservers.get(dom)?.disconnect();
		blockObservers.delete(dom);
	}

	override ignoreEvent(): boolean {
		return false;
	}
}

function lineIsFenced(state: EditorView["state"], lineNumber: number): boolean {
	let inFence = false;
	for (let i = 1; i <= lineNumber; i += 1) {
		if (/^\s*```/.test(state.doc.line(i).text)) inFence = !inFence;
	}
	return inFence;
}

function selectionTouches(view: EditorView, from: number, to: number): boolean {
	return view.state.selection.ranges.some(
		(range) => range.from <= to && range.to >= from,
	);
}

interface InlineRange {
	from: number;
	to: number;
	deco: Decoration;
}

function addInline(
	line: { from: number; text: string },
	builder: RangeSetBuilder<Decoration>,
): void {
	const text = line.text;
	if (!text || /^\s*\|/.test(text)) return;
	const ranges: InlineRange[] = [];
	const masked = text.split("");
	const mask = (from: number, to: number): void => {
		for (let index = from; index < to; index += 1) masked[index] = " ";
	};
	const addReplace = (from: number, to: number): void => {
		ranges.push({ from: line.from + from, to: line.from + to, deco: Decoration.replace({}) });
	};
	const addMark = (from: number, to: number, className: string): void => {
		if (to <= from) return;
		ranges.push({
			from: line.from + from,
			to: line.from + to,
			deco: Decoration.mark({ class: className }),
		});
	};

	// 行内代码先占位，避免其中的 ** / ~~ 被当成强调。
	const code = /`([^`\n]+)`/g;
	for (let match = code.exec(text); match; match = code.exec(text)) {
		const start = match.index;
		const end = start + match[0].length;
		addReplace(start, start + 1);
		addMark(start + 1, end - 1, "cm-lp-code");
		addReplace(end - 1, end);
		mask(start, end);
	}

	// 行内公式：光标不在行内时渲染成 KaTeX；避免把 $5 当公式。
	const math = /(?<!\\)\$([^$\n]+?)\$/g;
	for (let match = math.exec(text); match; match = math.exec(text)) {
		const value = match[1] ?? "";
		if (!value.trim() || value !== value.trim()) continue;
		const start = match.index;
		const end = start + match[0].length;
		ranges.push({
			from: line.from + start,
			to: line.from + end,
			deco: Decoration.replace({ widget: new MathWidget(value, false) }),
		});
		mask(start, end);
	}

	// 脚注引用渲染成上标，定义行由 richBlocksField 整块渲染。
	const footnote = /\[\^([^\]\n]+)\]/g;
	for (let match = footnote.exec(masked.join("")); match; match = footnote.exec(masked.join(""))) {
		const start = match.index;
		const end = start + match[0].length;
		ranges.push({
			from: line.from + start,
			to: line.from + end,
			deco: Decoration.replace({
				widget: new FootnoteWidget(match[1] ?? ""),
			}),
		});
		mask(start, end);
	}

	// 普通链接：[文字](url) 只保留文字，URL 在光标进入行时露出来。
	const link = /(?<!!)\[([^\]\n]+)\]\(([^)\s]+)\)/g;
	for (let match = link.exec(masked.join("")); match; match = link.exec(masked.join(""))) {
		const start = match.index;
		const textEnd = start + 1 + (match[1]?.length ?? 0);
		const end = start + match[0].length;
		addReplace(start, start + 1);
		addMark(start + 1, textEnd, "cm-lp-link");
		addReplace(textEnd, end);
		mask(start, end);
	}

	const source = masked.join("");
	const strong = /\*\*([^*\n]+)\*\*/g;
	for (let match = strong.exec(source); match; match = strong.exec(source)) {
		const start = match.index;
		const end = start + match[0].length;
		addReplace(start, start + 2);
		addMark(start + 2, end - 2, "cm-lp-strong");
		addReplace(end - 2, end);
	}
	const underscoreStrong = /__([^_\n]+)__/g;
	for (let match = underscoreStrong.exec(source); match; match = underscoreStrong.exec(source)) {
		const start = match.index;
		const end = start + match[0].length;
		addReplace(start, start + 2);
		addMark(start + 2, end - 2, "cm-lp-strong");
		addReplace(end - 2, end);
	}

	const em = /(?<![*_])\*([^*\n]+)\*(?![*_])/g;
	for (let match = em.exec(source); match; match = em.exec(source)) {
		const start = match.index;
		const end = start + match[0].length;
		addReplace(start, start + 1);
		addMark(start + 1, end - 1, "cm-lp-em");
		addReplace(end - 1, end);
	}
	const underscoreEm = /(?<![*_])_([^_\n]+)_(?![*_])/g;
	for (let match = underscoreEm.exec(source); match; match = underscoreEm.exec(source)) {
		const start = match.index;
		const end = start + match[0].length;
		addReplace(start, start + 1);
		addMark(start + 1, end - 1, "cm-lp-em");
		addReplace(end - 1, end);
	}

	const strike = /~~([^~\n]+)~~/g;
	for (let match = strike.exec(source); match; match = strike.exec(source)) {
		const start = match.index;
		const end = start + match[0].length;
		addReplace(start, start + 2);
		addMark(start + 2, end - 2, "cm-lp-del");
		addReplace(end - 2, end);
	}

	const wiki = /\[\[([^\]\n]+)\]\]/g;
	for (let match = wiki.exec(source); match; match = wiki.exec(source)) {
		const start = match.index;
		const end = start + match[0].length;
		addReplace(start, start + 2);
		addMark(start + 2, end - 2, "cm-lp-wikilink");
		addReplace(end - 2, end);
	}

	ranges.sort((a, b) => a.from - b.from || a.to - b.to);
	for (const range of ranges) builder.add(range.from, range.to, range.deco);
}

function buildRichBlocks(
	state: EditorState,
	assets: NoteAssets,
	hooks: LivePreviewHooks,
): DecorationSet {
	const doc = state.doc;
	const ranges: Array<{
		from: number;
		to: number;
		kind: string;
		source: string;
	}> = [];
	const touched = (from: number, to: number): boolean =>
		state.selection.ranges.some(
			(range) => range.from <= to && range.to >= from,
		);
	let lineNo = 1;
	// YAML frontmatter 原样显示，不走 Markdown 块渲染；否则开头的 --- 会被当成分隔线。
	if (doc.line(1).text.trim() === "---") {
		let end = 2;
		while (end <= doc.lines && doc.line(end).text.trim() !== "---") end += 1;
		if (end <= doc.lines) lineNo = end + 1;
	}
	while (lineNo <= doc.lines) {
		const line = doc.line(lineNo);
		const text = line.text;
		const trimmed = text.trim();
		let kind: string | null = null;
		let endLine = lineNo;

		const fence = /^\s*(```+|~~~+)/.exec(text);
		if (fence) {
			const marker = fence[1]!;
			kind = "code";
			endLine = lineNo + 1;
			while (endLine <= doc.lines) {
				if (doc.line(endLine).text.trim().startsWith(marker)) break;
				endLine += 1;
			}
			if (endLine > doc.lines) endLine = doc.lines;
		} else if (trimmed.startsWith("$$")) {
			if (trimmed.length > 4 && trimmed.endsWith("$$")) {
				kind = "math";
			} else {
				endLine = lineNo + 1;
				while (
					endLine <= doc.lines &&
					!doc.line(endLine).text.trim().endsWith("$$")
				) {
					endLine += 1;
				}
				if (endLine > doc.lines) {
					kind = null;
				} else {
					kind = "math";
				}
			}
		} else if (/^\s*>/.test(text)) {
			kind = "quote";
			endLine = lineNo;
			while (
				endLine + 1 <= doc.lines &&
				/^\s*>/.test(doc.line(endLine + 1).text)
			) {
				endLine += 1;
			}
		} else if (/^\s*\|/.test(text)) {
			let end = lineNo;
			let separator = false;
			while (end <= doc.lines && /^\s*\|/.test(doc.line(end).text)) {
				if (TABLE_SEP.test(doc.line(end).text)) separator = true;
				end += 1;
			}
			if (separator) {
				kind = "table";
				endLine = end - 1;
			}
		} else if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(text)) {
			kind = "hr";
		} else if (IMAGE_LINE.test(text) || EMBED_IMAGE_LINE.test(text)) {
			kind = "media";
		} else if (/^\s*\[\^[^\]]+\]:/.test(text)) {
			kind = "footnote";
			endLine = lineNo;
			while (
				endLine + 1 <= doc.lines &&
				/^(?:\s{2,}|\t)/.test(doc.line(endLine + 1).text) &&
				doc.line(endLine + 1).text.trim() !== ""
			) {
				endLine += 1;
			}
		}

		if (!kind) {
			lineNo += 1;
			continue;
		}
		const from = line.from;
		const to = doc.line(endLine).to;
		if (!touched(from, to)) {
			ranges.push({
				from,
				to,
				kind,
				source: doc.sliceString(from, to),
			});
		}
		lineNo = endLine + 1;
	}

	const builder = new RangeSetBuilder<Decoration>();
	for (const range of ranges) {
		builder.add(
			range.from,
			range.to,
			Decoration.replace({
				block: true,
				widget: new MarkdownBlockWidget(
					range.source,
					range.from,
					range.to,
					range.kind,
					assets,
					hooks,
				),
			}),
		);
	}
	return builder.finish();
}

function build(view: EditorView, assets: NoteAssets): DecorationSet {
	injectStyle();
	if (view.composing) return Decoration.none;
	const builder = new RangeSetBuilder<Decoration>();
	const doc = view.state.doc;
	// jsdom / 尚未 layout 时 visibleRanges 为空；小文档退化成全文，保证首屏可用。
	const visible =
		view.visibleRanges.length > 0
			? view.visibleRanges
			: doc.length <= 200_000
				? [{ from: 0, to: doc.length }]
				: [];
	if (visible.length === 0) return Decoration.none;
	const first = doc.lineAt(visible[0]!.from).number;
	const last = doc.lineAt(visible.at(-1)!.to).number;
	let lineNo = first;

	while (lineNo <= last) {
		const line = doc.line(lineNo);
		if (lineIsFenced(view.state, lineNo) || /^\s*(```+|~~~+)/.test(line.text)) {
			lineNo += 1;
			continue;
		}
		const text = line.text;
		const trimmed = text.trim();
		const touched = selectionTouches(view, line.from, line.to);

		// 代码 / 数学 / 引用 / 表格 / 媒体 / 脚注定义由 richBlocksField 整块渲染；
		// 光标进入时这里只负责把源码露出来。
		if (/^\s*>/.test(text)) {
			if (!touched) {
				lineNo += 1;
				continue;
			}
			builder.add(
				line.from,
				line.from,
				Decoration.line({ class: "cm-lp-quote-line" }),
			);
			lineNo += 1;
			continue;
		}
		if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(text)) {
			if (!touched) {
				lineNo += 1;
				continue;
			}
			builder.add(
				line.from,
				line.from,
				Decoration.line({ class: "cm-lp-hr-line" }),
			);
			lineNo += 1;
			continue;
		}
		if (IMAGE_LINE.test(text) || EMBED_IMAGE_LINE.test(text)) {
			if (!touched) {
				lineNo += 1;
				continue;
			}
			lineNo += 1;
			continue;
		}
		if (trimmed.startsWith("$$")) {
			lineNo += 1;
			continue;
		}
		if (/^\s*\[\^[^\]]+\]:/.test(text)) {
			if (!touched) {
				lineNo += 1;
				continue;
			}
		}

		const heading = /^(#{1,6})(\s+)/.exec(text);
		if (heading) {
			const level = heading[1]!.length;
			builder.add(
				line.from,
				line.from,
				Decoration.line({ class: `cm-lp-h${level}` }),
			);
			if (!touched) {
				builder.add(
					line.from,
					line.from + level + heading[2]!.length,
					Decoration.replace({}),
				);
			}
		} else if (/^\s*(?:[-*+]|\d+[.)])\s/.test(text)) {
			builder.add(
				line.from,
				line.from,
				Decoration.line({ class: "cm-lp-list-line" }),
			);
		}

		const task = TASK.exec(text);
		if (task) {
			if (!touched) {
				const indent = /^\s*/.exec(task[1] ?? "")?.[0].length ?? 0;
				builder.add(
					line.from + indent,
					line.from + task[0].length,
					Decoration.replace({
						widget: new TaskWidget(task[2] !== " ", lineNo - 1),
					}),
				);
			}
			lineNo += 1;
			continue;
		}

		const bullet = /^(\s*)([-*+])\s+/.exec(text);
		if (bullet && !touched) {
			builder.add(
				line.from + bullet[1]!.length,
				line.from + bullet[0].length,
				Decoration.replace({ widget: new BulletWidget() }),
			);
		}
		const ordered = /^(\s*)(\d+[.)])(\s+)/.exec(text);
		if (ordered && !touched) {
			builder.add(
				line.from + ordered[1]!.length,
				line.from + ordered[1]!.length + ordered[2]!.length,
				Decoration.mark({ class: "cm-lp-number" }),
			);
		}

		if (!TASK.test(text) && !touched) addInline(line, builder);
		lineNo += 1;
	}

	return builder.finish();
}

/** 表格跨行：block decoration 不能由 ViewPlugin 提供，放 StateField。 */
/** 给 EditorView 的扩展；资产解析器由 text 插件注入。 */
export function livePreview(
	assets: NoteAssets,
	hooks: LivePreviewHooks = {},
): Extension {
	const richBlocks = StateField.define<DecorationSet>({
		create: (state) => buildRichBlocks(state, assets, hooks),
		update: (decorations, transaction) =>
			transaction.docChanged || transaction.selection
				? buildRichBlocks(transaction.state, assets, hooks)
				: decorations,
		provide: (field) => EditorView.decorations.from(field),
	});
	const plugin = ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;
			private readonly view: EditorView;

			constructor(view: EditorView) {
				this.view = view;
				this.decorations = build(view, assets);
			}

			update(update: ViewUpdate): void {
				if (
					update.docChanged ||
					update.selectionSet ||
					update.viewportChanged
				) {
					this.decorations = build(this.view, assets);
				}
			}
		},
		{
			decorations: (instance) => instance.decorations,
			provide: (extension) =>
				EditorView.atomicRanges.of(
					(view) => view.plugin(extension)?.decorations ?? Decoration.none,
				),
		},
	);
	return [
		richBlocks,
		EditorView.atomicRanges.of(
			(view) => view.state.field(richBlocks) ?? Decoration.none,
		),
		plugin,
	];
}
