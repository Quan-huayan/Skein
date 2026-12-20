import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import meta from '@skein/plugin-meta-sqlite'
import ui from '@skein/plugin-ui'
import commands from '@skein/plugin-commands'
import protocols from '@skein/plugin-protocols'
import settings from '@skein/plugin-settings'
import i18n from '@skein/plugin-i18n'
import appearance from '@skein/plugin-appearance'
import workspace from '@skein/plugin-workspace'
import text from '@skein/plugin-text'
import editor from '@skein/plugin-editor'
import organize from '@skein/plugin-organize'
import search from '@skein/plugin-search'
import status from '@skein/plugin-status'
import ai from '@skein/plugin-ai'
import todos from '@skein/plugin-todos'
import schedule from '@skein/plugin-schedule'
import pdf from '@skein/plugin-pdf'
import exportPdf from '@skein/plugin-export-pdf'
import macro from '@skein/plugin-macro'
import entry from '@skein/plugin-entry'

/**
 * 顺序是显式的装配顺序：provider 先于消费者。
 * isolate 是 bootstrap 展开作用域的声明，不是插件依赖。
 *
 * `required: false` 的条目由设置的 `plugin.<id>` 开关实时装卸；
 * 核心插件（storage / meta / ui / commands / protocols / settings / i18n / appearance / workspace / text / editor）不可关闭。
 */
export const bundle: SkeinBundle = {
  name: 'default',
  entries: [
    {
      plugin: storage,
      isolate: 'fs',
      label: '存储',
      description: 'vault 文件系统与内容哈希',
      required: true,
    },
    {
      plugin: meta,
      isolate: 'store',
      label: '元数据',
      description: 'app-data 与索引底座',
      required: true,
    },
    { plugin: ui, label: '画布', description: 'UI Tree、布局与角色', required: true },
    { plugin: commands, label: '命令', description: '命令注册表', required: true },
    {
      plugin: protocols,
      label: '协议',
      description: '节点归属与阐释协议注册',
      required: true,
    },
    { plugin: settings, label: '设置', description: '设置面板与持久化', required: true },
    {
      plugin: i18n,
      label: '语言',
      description: '界面语言与文案适配',
      required: true,
    },
    {
      plugin: appearance,
      label: '外观',
      description: '主题、字体与阅读尺寸',
      required: true,
    },
    { plugin: workspace, label: '工作区', description: 'WorkspaceDoc 的加载与保存', required: true },
    { plugin: text, label: '笔记', description: 'Markdown 内容、卡片与 block', required: true },
    {
      plugin: editor,
      label: '编辑器',
      description: 'desk / 浮窗 / Live Preview',
      required: true,
    },
    {
      plugin: organize,
      label: '视图与整理',
      description: '画布 / 列表切换、收纳槽与显式整理',
      required: true,
    },
    {
      plugin: search,
      label: '搜索',
      description: '搜索与快速切换（Ctrl/Cmd+K）',
      required: false,
    },
    {
      plugin: status,
      label: '状态栏',
      description: 'screen 文档里的状态栏与插件状态项',
      required: false,
    },
    {
      plugin: ai,
      label: 'AI 助手',
      description: 'API Key、Tool Use 与 MCP',
      required: false,
    },
    {
      plugin: todos,
      label: '待办',
      description: 'TODO 列表、面板与状态栏摘要',
      required: false,
    },
    {
      plugin: schedule,
      label: '日程',
      description: '日程管理、议程面板与状态栏下一项',
      required: false,
    },
    {
      plugin: pdf,
      label: 'PDF 文献',
      description: 'PDF 导入、文献库、阅读器与文献笔记',
      required: false,
    },
    {
      plugin: exportPdf,
      label: '导出 PDF',
      description: '把笔记渲染成打印页并保存为 PDF',
      required: false,
    },
    {
      plugin: macro,
      label: '宏',
      description: '功能节点克隆、命令组合与节点模板',
      required: false,
    },
    {
      plugin: entry,
      label: '入口',
      description: '外部软件入口、URL / Deep Link 与可扩展的入口类型',
      required: false,
    },
  ],
}

export default bundle
