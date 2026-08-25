#!/usr/bin/env node
/**
 * npm-auth — 手动安全配置 npm 发布 token。
 *
 * 用法：
 *   node scripts/npm-auth.mjs            # 交互式输入 token 并写入 ~/.npmrc
 *   node scripts/npm-auth.mjs --clear    # 从 ~/.npmrc 移除已保存的 token
 *
 * 特性：
 *   - 输入时隐藏回显（不把 token 显示在终端/日志）
 *   - 写入 ~/.npmrc 并设置权限 600
 *   - 自动验证 token（npm whoami），无效则回滚并报错
 *   - 不打印 token 本身
 */
import { createInterface } from 'node:readline'
import { existsSync, readFileSync, writeFileSync, chmodSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const NPMRC = join(homedir(), '.npmrc')
const REGISTRY = 'https://registry.npmjs.org/'
const AUTH_LINE_PREFIX = `${REGISTRY}:_authToken=`

function readSecret(prompt) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    // Mask input: replace every echoed character with '*'.
    const originalWrite = rl._writeToOutput.bind(rl)
    rl._writeToOutput = (string) => {
      if (string.includes(prompt)) {
        originalWrite(string)
      } else if (string.trim()) {
        originalWrite('*')
      } else {
        originalWrite(string)
      }
    }
    rl.question(prompt, (answer) => {
      rl.close()
      resolve(answer.trim())
    })
  })
}

function readNpmrc() {
  return existsSync(NPMRC) ? readFileSync(NPMRC, 'utf8') : ''
}

function stripAuthToken(content) {
  return content
    .split('\n')
    .filter((line) => !line.trim().startsWith(AUTH_LINE_PREFIX))
    .join('\n')
}

function clearToken() {
  const content = readNpmrc()
  const next = stripAuthToken(content)
  if (next === content) {
    console.log('~/.npmrc 中没有找到已保存的 npm token，无需清理。')
    return
  }
  writeFileSync(NPMRC, next)
  console.log(`已从 ${NPMRC} 移除 npm token。`)
}

async function main() {
  const action = process.argv[2] || 'login'

  if (action === '--clear' || action === 'clear') {
    clearToken()
    return
  }

  if (action !== 'login' && action !== undefined) {
    console.error('用法：node scripts/npm-auth.mjs [--clear]')
    process.exit(1)
  }

  const token = await readSecret('Paste your npm token (input hidden): ')
  if (!token) {
    console.error('未输入 token。')
    process.exit(1)
  }

  // Write token to ~/.npmrc, removing any previous token line first.
  const content = stripAuthToken(readNpmrc())
  const next = `${content.trim() ? content.trim() + '\n' : ''}${AUTH_LINE_PREFIX}${token}\n`
  writeFileSync(NPMRC, next)
  try {
    chmodSync(NPMRC, 0o600)
  } catch { /* Windows 无 POSIX 权限概念，忽略 */ }

  // Verify with npm whoami.
  const result = spawnSync('npm', ['whoami'], { stdio: 'pipe', encoding: 'utf8' })
  if (result.status === 0) {
    const user = result.stdout.trim()
    console.log(`✅ npm 登录成功：${user}`)
    console.log(`已保存到 ${NPMRC}（权限 600）。`)
    console.log('可以执行 npm publish 了。')
  } else {
    console.error('❌ token 无效或无法验证：', result.stderr.trim())
    // Rollback: remove the invalid token.
    writeFileSync(NPMRC, stripAuthToken(readNpmrc()))
    console.error('已回滚，未保存无效 token。')
    process.exit(1)
  }
}

main()
