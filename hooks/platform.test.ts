/**
 * @author Shakib
 * @since 15/10/26
 */
import { expect, test } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'

import { commandOf, dirOf, isWindowsPath, resetPlatform, shimTarget, toSlashes } from './lib/platform'

test('runs an npm shim through node instead of cmd.exe', async () => {
  const shim = '@IF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n)\r\n"%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n'
  expect(shimTarget(shim)).toBe('node_modules/@openai/codex/bin/codex.js')
  expect(shimTarget('"%~dp0\\node_modules\\opencode-ai\\bin\\opencode.cjs" %*')).toBe('node_modules/opencode-ai/bin/opencode.cjs')
  expect(shimTarget('@echo off\r\nopencode.exe %*')).toBeUndefined()
})

test('handles Windows paths with forward slashes', async () => {
  expect(toSlashes('C:\\Users\\me\\app')).toBe('C:/Users/me/app')
  expect(toSlashes('/Users/me/app')).toBe('/Users/me/app')
  expect(dirOf('C:\\Users\\me\\AppData\\Roaming\\npm\\codex.cmd')).toBe('C:/Users/me/AppData/Roaming/npm')
  expect(isWindowsPath('D:\\work\\repo')).toBe(true)
  expect(isWindowsPath('D:/work/repo')).toBe(true)
  expect(isWindowsPath('\\\\server\\share')).toBe(true)
  expect(isWindowsPath('/home/me/repo')).toBe(false)
})

const NVM = 'C:/Users/me/AppData/Local/nvm'
const INSTALL = `${NVM}/installs/v26.11.1`
const shimFor = (script: string) => `@IF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n)\r\n"%_prog%"  "%dp0%\\${script}" %*\r\n`

/** Native Windows where `where.exe` answers `found`, and `npm prefix -g` and `node -p process.execPath` answer as given. */
const windowsWith = (found: string[], files: Record<string, string>, answers: { prefix?: string; execPath?: string }) => {
  const runs: string[][] = []
  const $ = {
    env: { get: async (name: string) => (name === 'OS' ? 'Windows_NT' : '') },
    fs: {
      read: async (path: string) => {
        if (path in files) return files[path]!
        throw new Error(`no such file: ${path}`)
      },
      exists: async (path: string) => path in files,
    },
    process: {
      run: async (argv: string[]) => {
        runs.push(argv)
        if (argv[0] === 'where.exe') return { exitCode: found.length ? 0 : 1, stdout: found.join('\r\n'), stderr: '' }
        if (argv[0] === 'npm') return answers.prefix === undefined ? { exitCode: 1, stdout: '', stderr: 'npm failed' } : { exitCode: 0, stdout: `${answers.prefix}\r\n`, stderr: '' }
        if (argv[0] === 'node') return answers.execPath === undefined ? { exitCode: 1, stdout: '', stderr: '' } : { exitCode: 0, stdout: `${answers.execPath}\r\n`, stderr: '' }
        throw new Error(`unexpected ${argv.join(' ')}`)
      },
    },
  } as unknown as EngineInterface
  return { $, runs }
}

test('runs the shim under npm\'s global prefix when a version manager put only an .exe proxy on PATH (#35)', async () => {
  resetPlatform()
  const files = { [`${INSTALL}/nvmbin.cmd`]: shimFor('node_modules\\command-code\\dist\\cli.js'), [`${INSTALL}/node.exe`]: '' }
  const { $, runs } = windowsWith([`C:\\Users\\me\\AppData\\Local\\nvm\\.nodejs\\nvmbin.exe`], files, { prefix: 'C:\\Users\\me\\AppData\\Local\\nvm\\installs\\v26.11.1\\' })
  expect(await commandOf($, 'nvmbin')).toEqual([`${INSTALL}/node.exe`, `${INSTALL}/node_modules/command-code/dist/cli.js`])
  expect(runs.map(argv => argv[0])).toEqual(['where.exe', 'npm'])
  resetPlatform()
})

test('falls back to the running Node\'s folder when npm cannot say its prefix, and to node on PATH without a node.exe there', async () => {
  resetPlatform()
  const files = { [`${INSTALL}/nodedirbin.cmd`]: shimFor('node_modules\\nodedirbin\\bin\\run.mjs') }
  const { $ } = windowsWith([`${NVM}/.nodejs/nodedirbin.exe`], files, { execPath: 'C:\\Users\\me\\AppData\\Local\\nvm\\installs\\v26.11.1\\node.exe' })
  expect(await commandOf($, 'nodedirbin')).toEqual(['node', `${INSTALL}/node_modules/nodedirbin/bin/run.mjs`])
  resetPlatform()
})

test('keeps running a real .exe when no npm shim for it exists under the prefix', async () => {
  resetPlatform()
  const exe = 'C:\\Program Files\\Tool\\nativebin.exe'
  const { $ } = windowsWith([exe], {}, { prefix: INSTALL, execPath: `${INSTALL}/node.exe` })
  expect(await commandOf($, 'nativebin')).toEqual([exe])
  resetPlatform()
})

test('runs an .exe as before, asking npm nothing, when a .cmd is also on PATH', async () => {
  resetPlatform()
  const exe = 'C:\\tools\\bothbin.exe'
  const { $, runs } = windowsWith([exe, 'C:\\Users\\me\\AppData\\Roaming\\npm\\bothbin.cmd'], {}, { prefix: INSTALL })
  expect(await commandOf($, 'bothbin')).toEqual([exe])
  expect(runs.map(argv => argv[0])).toEqual(['where.exe'])
  resetPlatform()
})
