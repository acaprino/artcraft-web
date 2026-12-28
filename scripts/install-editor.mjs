// This file also ships standalone at the root of each npm package.
import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const marker = '.artcraft-editor.json'
function receipt(dir, editorSha256) {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== marker)
    .map((entry) => relative(dir, join(entry.parentPath, entry.name))).sort()
  for (const required of ['index.html', 'NOTICE', 'LICENSE-MIT', 'LICENSE-APACHE']) {
    if (!files.includes(required)) throw new Error(`${dir}: missing ${required}`)
  }
  return JSON.stringify({ editorSha256, files: files.map((name) => [name, hash('sha256', readFileSync(join(dir, name)))]) })
}

async function install({ engine, tag, upstream, editorSha256 }, out) {
  if (upstream !== `https://github.com/storytold/${engine}` || !/^[a-z]+$/.test(engine) ||
      !/^v\d+\.\d+\.\d+$/.test(tag) || !/^[a-f0-9]{64}$/.test(editorSha256)) throw new Error('Invalid editor pin')
  if (existsSync(out)) {
    const file = join(out, marker)
    if (existsSync(file) && readFileSync(file, 'utf8') === receipt(out, editorSha256)) {
      console.log(`${engine} ${tag} already installed at ${out}`)
      return
    }
    throw new Error(`Refusing to overwrite ${out}. Choose a new editor directory.`)
  }

  const name = `${engine}-web-${tag.slice(1)}`
  const response = await fetch(`${upstream}/releases/download/${tag}/${name}.zip`)
  if (!response.ok) throw new Error(`${name}.zip: HTTP ${response.status}`)
  const bytes = await response.bytes()
  if (hash('sha256', bytes) !== editorSha256) throw new Error(`${name}.zip: SHA-256 mismatch`)

  mkdirSync(dirname(out), { recursive: true })
  const stage = mkdtempSync(join(dirname(out), '.artcraft-editor-'))
  try {
    writeFileSync(join(stage, 'editor.zip'), bytes)
    if (process.platform === 'win32') execFileSync('tar', ['-xf', 'editor.zip'], { cwd: stage })
    else execFileSync('unzip', ['-q', 'editor.zip'], { cwd: stage })
    const site = join(stage, name)
    writeFileSync(join(site, marker), receipt(site, editorSha256), { flag: 'wx' })
    renameSync(site, out)
    console.log(`Installed ${engine} ${tag} at ${out}`)
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

const args = process.argv.slice(2)
const pkg = join(import.meta.dirname, 'package.json')
if (existsSync(pkg)) {
  if (args.length !== 1 || !args[0]) throw new Error('Usage: node install-editor.mjs <new-directory>')
  await install(JSON.parse(readFileSync(pkg, 'utf8')).artcraft, resolve(args[0]))
} else {
  const { ENGINE_NAMES, readPin, root } = await import('./common.mjs')
  const [engine, out] = args
  if (args.length > 2 || (args.length && !ENGINE_NAMES.includes(engine))) throw new Error('Usage: node scripts/install-editor.mjs [engine [new-directory]]')
  for (const name of engine ? [engine] : ENGINE_NAMES) {
    const { repo, tag, editorSha256 } = readPin(name)
    await install({ engine: name, tag, upstream: repo, editorSha256 }, out ? resolve(out) : join(root, '.cache', 'editors', name))
  }
}
