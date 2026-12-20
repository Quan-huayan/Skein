import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import meta from '@skein/plugin-meta-sqlite'
import commands from '@skein/plugin-commands-v2'
import commandPalette from '@skein/plugin-command-palette-v2'
import help from '@skein/plugin-help-v2'
import screen from '@skein/plugin-screen-v2'
import settings from '@skein/plugin-settings'
import editor from '@skein/plugin-editor-v2'
import todos from '@skein/plugin-todos'
import schedule from '@skein/plugin-schedule'
import ai from '@skein/plugin-ai'
import pdfV2 from '@skein/plugin-pdf-v2'
import macroV2 from '@skein/plugin-macro-v2'
import protocols from '@skein/plugin-protocols'
import pointer from '@skein/plugin-pointer'
import markdownView from '@skein/plugin-markdown-view'
import note from '@skein/plugin-note'
import block from '@skein/plugin-block'
import label from '@skein/plugin-label'
import relation from '@skein/plugin-relation'
import workbench from '@skein/plugin-workbench'
import organize from '@skein/plugin-organize-v2'
import status from '@skein/plugin-status-v2'
import i18n from '@skein/plugin-i18n'
import appearance from '@skein/plugin-appearance'
import exportPdf from '@skein/plugin-export-pdf-v2'
import toolbar from '@skein/plugin-toolbar-v2'
import entry from '@skein/plugin-entry-v2'
import search from '@skein/plugin-search-v2'
import stage from '@skein/plugin-stage'

/**
 * v2 的默认 profile：节点内核 + 一组可关闭的功能插件。
 * required 是启动内核；required: false 的插件由 settings 的 plugin.<id> 控制。
 */
export const bundle: SkeinBundle = {
  name: 'v2',
  entries: [
    { plugin: storage, isolate: 'fs', label: '存储', required: true },
    { plugin: meta, isolate: 'store', label: '元数据', required: true },
    { plugin: protocols, label: '协议', required: true },
    { plugin: pointer, label: '指针会话', required: true },
    { plugin: commands, label: '命令', required: true },
    { plugin: commandPalette, label: '命令面板', required: false, defaultEnabled: false },
    { plugin: help, label: '帮助', required: false, defaultEnabled: false },
    { plugin: screen, label: '屏幕', required: true },
    { plugin: settings, label: '设置', required: true },
    { plugin: markdownView, label: 'Markdown 阅读', required: true },
    { plugin: note, label: '笔记', required: true },
    { plugin: block, label: '块', required: true },
    { plugin: editor, label: '编辑器', required: true },
    { plugin: label, label: '标签', required: false, defaultEnabled: false },
    { plugin: relation, label: '连接短语', required: true },
    { plugin: entry, label: '入口', required: false, defaultEnabled: false },
    { plugin: search, label: '搜索', required: false, defaultEnabled: false },
    { plugin: workbench, label: '工作台', required: true },
    { plugin: organize, label: '视图与整理', required: false, defaultEnabled: false },
    { plugin: status, label: '状态栏', required: false, defaultEnabled: false },
    { plugin: appearance, label: '外观', required: true },
    { plugin: i18n, label: '语言', required: true },
    { plugin: exportPdf, label: '导出 PDF', required: false, defaultEnabled: false },
    { plugin: toolbar, label: '顶部工具栏', required: true },
    { plugin: stage, label: '舞台', required: true },
    { plugin: todos, label: '待办', required: false, defaultEnabled: false },
    { plugin: schedule, label: '日程', required: false, defaultEnabled: false },
    { plugin: ai, label: 'AI 助手', required: false, defaultEnabled: false },
    { plugin: pdfV2, label: 'PDF 文献', required: false, defaultEnabled: false },
    { plugin: macroV2, label: '宏', required: false, defaultEnabled: false },
  ],
}

export default bundle
