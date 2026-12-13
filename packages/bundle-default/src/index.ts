import type { SkeinBundle } from '@skein/protocol'
import storage from '@skein/plugin-storage-fs'
import meta from '@skein/plugin-meta-sqlite'
import ui from '@skein/plugin-ui'
import commands from '@skein/plugin-commands'
import settings from '@skein/plugin-settings'
import i18n from '@skein/plugin-i18n'
import appearance from '@skein/plugin-appearance'
import workspace from '@skein/plugin-workspace'
import text from '@skein/plugin-text'
import editor from '@skein/plugin-editor'
import search from '@skein/plugin-search'

/**
 * 顺序是显式的装配顺序：provider 先于消费者。
 * isolate 是 bootstrap 展开作用域的声明，不是插件依赖。
 *
 * `required: false` 的条目由设置的 `plugin.<id>` 开关在下次启动时过滤；
 * 核心插件（storage / meta / ui / commands / settings / i18n / appearance / workspace / text / editor）不可关闭。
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
      plugin: search,
      label: '搜索',
      description: '搜索与快速切换（Ctrl/Cmd+K）',
      required: false,
    },
  ],
}

export default bundle
