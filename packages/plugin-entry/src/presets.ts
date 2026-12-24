import type { EntryDraft, EntryTone } from './service.js'
import { URL_PROVIDER_KIND } from './service.js'

export interface EntryPreset {
  title: string
  target: string
  icon: string
  tone: EntryTone
}

/** 常用软件预设；与旧入口插件保持同一份清单。 */
export const ENTRY_PRESETS: readonly EntryPreset[] = [
  { title: '飞书', target: 'https://www.feishu.cn/', icon: '飞', tone: 'blue' },
  { title: '钉钉', target: 'https://www.dingtalk.com/', icon: '钉', tone: 'cyan' },
  { title: '腾讯文档', target: 'https://docs.qq.com/', icon: '文', tone: 'green' },
  { title: 'Notion', target: 'https://www.notion.so/', icon: 'N', tone: 'slate' },
  { title: 'GitHub', target: 'https://github.com/', icon: 'G', tone: 'violet' },
  { title: 'Figma', target: 'https://www.figma.com/', icon: 'F', tone: 'rose' },
  { title: 'Slack', target: 'https://app.slack.com/', icon: '#', tone: 'amber' },
  { title: 'ChatGPT', target: 'https://chatgpt.com/', icon: '✦', tone: 'green' },
]

/** 预设 → 入口草稿；两个创建入口（popover / 管理面板）共用。 */
export const presetDraft = (preset: EntryPreset): EntryDraft => ({
  title: preset.title,
  icon: preset.icon,
  tone: preset.tone,
  action: { kind: URL_PROVIDER_KIND, url: preset.target },
})

/** 展示用主机名：去掉协议与结尾斜杠。 */
export const presetHost = (preset: EntryPreset): string =>
  preset.target.replace(/^https?:\/\//, '').replace(/\/$/, '')
