#!/usr/bin/env node
// Tauri 的 beforeDevCommand / beforeBuildCommand 入口。
//
// 不把 corepack 或 pnpm 写死：Windows 上可能没有 corepack，WSL 里的 `pnpm`
// 又可能是 Windows 的 shim（在 Linux 下会直接崩）。这里先探测哪个能跑：
//   1. pnpm --version
//   2. corepack --version → corepack pnpm
// 然后把参数原样转给 pnpm，cwd 固定为仓库根目录，省掉 `cd ../../..` 和 sh。
import { spawn, spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const useShell = process.platform === 'win32'

function usable(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { stdio: 'ignore', shell: useShell })
  return result.status === 0
}

let runner
if (usable('pnpm', ['--version'])) {
  runner = { command: 'pnpm', prefix: [] }
} else if (usable('corepack', ['--version'])) {
  runner = { command: 'corepack', prefix: ['pnpm'] }
} else {
  console.error(
    '[skein] 找不到 pnpm 或 corepack。先装 pnpm：\n' +
      '  npm install -g pnpm@12.21.0\n' +
      '或者用 corepack：corepack enable pnpm',
  )
  process.exit(1)
}

const child = spawn(runner.command, [...runner.prefix, ...args], {
  cwd: root,
  stdio: 'inherit',
  shell: useShell,
})

function killTree() {
  if (child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    child.kill('SIGTERM')
  }
}

// Tauri 退出时会杀掉这个 wrapper；把 pnpm / vite 的子进程树一起收掉，
// 否则 Windows 上容易留下后台 vite。
process.on('SIGINT', killTree)
process.on('SIGTERM', killTree)
process.on('exit', killTree)

child.on('error', (error) => {
  console.error(`[skein] 启动 ${runner.command} 失败：${error.message}`)
  process.exit(1)
})

child.on('exit', (code, signal) => {
  process.exit(code ?? (signal ? 1 : 0))
})
