import { Service, type Context } from "cordis";
import type { EntityId, Node, Screen } from "@skein/protocol";
import type { NoteHost } from "@skein/plugin-text";

/** 一个可挂进 desk / 浮窗的视图句柄。 */
export interface ViewHandle {
	readonly element: HTMLElement;
	readonly title: string;
	focus(): void;
	flush(): Promise<boolean>;
	dispose(): void;
}

export interface ViewCreateContext {
	ctx: Context;
	text: NoteHost;
	screen: Screen;
	node: Node;
	noteId: EntityId | null;
}

export interface ViewDefinition {
	type: string;
	create(context: ViewCreateContext): Promise<ViewHandle | null>;
}

export interface ViewRegistry {
	register(definition: ViewDefinition): () => void;
	get(type: string): ViewDefinition | undefined;
	types(): string[];
}

declare module "cordis" {
	interface Context {
		views: ViewRegistry;
	}
}

/**
 * 通用视图注册表。
 *
 * editor 是内置视图；别的插件可以注册 outline / history / backlinks 等，
 * desk 的 tab 与浮窗只认 ViewHandle，不认具体视图类型。
 */
export class ViewRegistryService extends Service implements ViewRegistry {
	private readonly definitions = new Map<string, ViewDefinition>();

	constructor(ctx: Context) {
		super(ctx, "views");
	}

	register(definition: ViewDefinition): () => void {
		if (!definition.type) throw new Error("视图类型不能为空");
		if (this.definitions.has(definition.type)) {
			throw new Error(`视图类型重复注册：${definition.type}`);
		}
		this.definitions.set(definition.type, definition);
		const disposeType = this.ctx.ui.registerItemType(definition.type, {
			supports: ["view"],
		});
		const disposeRole = this.ctx.ui.registerRole(definition.type, "view", {
			render: () => undefined,
		});
		return () => {
			disposeRole();
			disposeType();
			this.definitions.delete(definition.type);
		};
	}

	get(type: string): ViewDefinition | undefined {
		return this.definitions.get(type);
	}

	types(): string[] {
		return [...this.definitions.keys()];
	}
}
