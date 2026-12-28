import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

export const root = resolve(import.meta.dirname, '..')

/** One entry per engine: the exported document class and the formats it opens. */
export const ENGINES = {
  pdfcraft: { documentClass: 'PdfDocument', formats: ['pdf'] },
  wordcraft: { documentClass: 'DocxDocument', formats: ['docx'] },
  gridcraft: { documentClass: 'XlsxDocument', formats: ['xlsx', 'xlsm'] },
  deckcraft: { documentClass: 'PptxDocument', formats: ['pptx', 'pptm'] },
}
export const ENGINE_NAMES = Object.keys(ENGINES)

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
export const readPin = (engine) => JSON.parse(readFileSync(join(root, 'pins', `${engine}.json`), 'utf8'))
export const exeSuffix = process.platform === 'win32' ? '.exe' : ''

export function parseEngines(args) {
  const names = args.filter((arg) => !arg.startsWith('--'))
  const unknown = names.filter((name) => !ENGINES[name])
  if (unknown.length) throw new Error(`Unknown engine: ${unknown.join(', ')} (valid: ${ENGINE_NAMES.join(', ')})`)
  return names.length ? names : ENGINE_NAMES
}

export function assertPreviewLock(engine, original, updated) {
  const packages = (text) => new Set([...text.matchAll(/\[\[package\]\]\s+name = "([^"]+)"\s+version = "([^"]+)"/g)]
    .map(([, name, version]) => `${name}@${version}`))
  const before = packages(original)
  const after = packages(updated)
  const lost = [...before.difference(after)]
  const added = [...after.difference(before)]
  if (!before.size || lost.length || added.length !== 1 || !added[0].startsWith(`jcode_${engine}_preview@`)) {
    throw new Error(`${engine}: unexpected Cargo.lock changes (removed: ${lost.join(', ')}; added: ${added.join(', ')})`)
  }
}

export function distFiles(dist) {
  return readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dist, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort()
}

/** Checks the exact bytes in dist/<engine> against the pin and the recorded provenance. Returns problems. */
export function verifyDist(engine, dist = join(root, 'dist', engine)) {
  const problems = []
  const meta = ENGINES[engine]
  const pin = readPin(engine)
  let provenance
  try { provenance = JSON.parse(readFileSync(join(dist, 'provenance.json'), 'utf8')) } catch { return [`${engine}: missing or invalid provenance.json`] }
  if (provenance.engine !== engine || provenance.tag !== pin.tag || provenance.commit !== pin.commit) problems.push(`${engine}: dist was built from ${provenance.tag}@${provenance.commit}, pin is ${pin.tag}@${pin.commit}`)
  if (provenance.fontCommit !== readPin('wordcraft').commit) problems.push(`${engine}: shared WordCraft fonts do not match the pin`)
  const required = [`${engine}.js`, `${engine}_bg.wasm`, `${engine}.d.ts`, 'LICENSE-MIT', 'LICENSE-APACHE', 'LICENSE-artcraft-web-MIT', 'NOTICE', 'JCODE-NOTICE.txt',
    'OFL-Inter.txt', 'OFL-JetBrainsMono.txt', 'OFL-SourceSans3.txt', 'OFL-SourceSerif4.txt']
  if (engine === 'gridcraft' || engine === 'deckcraft') {
    required.push('epaint-UFL.txt', 'epaint-OFL.txt', 'epaint-Hack-Regular.txt', 'epaint-emoji-icon-font-mit-license.txt', 'epaint-egui-icons.txt')
  }
  for (const name of required) if (!provenance.files?.[name]) problems.push(`${engine}: provenance does not list ${name}`)
  const actual = new Set(distFiles(dist))
  for (const [name, digest] of Object.entries(provenance.files ?? {})) {
    const file = join(dist, name)
    if (!actual.has(name)) problems.push(`${engine}: missing ${name}`)
    else if (sha256(readFileSync(file)) !== digest) problems.push(`${engine}: ${name} changed after the build`)
  }
  const wasmFile = join(dist, `${engine}_bg.wasm`)
  if (existsSync(wasmFile)) {
    const wasm = readFileSync(wasmFile)
    if (!WebAssembly.validate(wasm)) problems.push(`${engine}: invalid WebAssembly`)
    if (!wasm.includes(Buffer.from(pin.tag))) problems.push(`${engine}: wasm does not report the pinned version ${pin.tag}`)
  }
  const glueFile = join(dist, `${engine}.js`)
  if (existsSync(glueFile)) {
    const glue = readFileSync(glueFile, 'utf8')
    if (!glue.includes(`export class ${meta.documentClass}`)) problems.push(`${engine}: missing export ${meta.documentClass}`)
    if (!glue.includes(`${engine}_bg.wasm`) || /https?:\/\//.test(glue)) problems.push(`${engine}: bindings must load only the local wasm`)
  }
  const extra = [...actual].filter((name) => !provenance.files?.[name] && name !== 'provenance.json')
  if (extra.length) problems.push(`${engine}: files not in provenance: ${extra.join(', ')}`)
  return problems
}
