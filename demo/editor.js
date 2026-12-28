import { createAgent } from './agent.js'

const engines = { docx: 'wordcraft', xlsx: 'gridcraft', pptx: 'deckcraft', pdf: 'pdfcraft' }

function download(file) {
  const link = document.createElement('a')
  link.download = file.name
  link.href = URL.createObjectURL(file)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

async function until(promise, signal, ms, message) {
  signal.throwIfAborted()
  let timer, abort
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new DOMException(message, 'TimeoutError')), ms)
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
    })])
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
}

// PdfCraft 0.23.2 queues control requests without requesting a repaint. Its pinned
// eframe listens to pageshow to wake an idle canvas. Never replay a command.
async function wakePdf(api, response) {
  const view = api.ownerDocument.defaultView
  const wake = setTimeout(() => view.dispatchEvent(new view.Event('pageshow')), 100)
  try {
    return await response
  } finally {
    clearTimeout(wake)
  }
}

async function openFile(engine, api, frame, name, bytes, signal) {
  if (engine === 'pdfcraft') {
    // PdfCraft has no byte-based open command or "opened" event. Check the actual active PDF.
    frame.contentWindow.postMessage({ type: 'pdfcraft:open', name, bytes }, location.origin, [bytes])
    const deadline = Date.now() + 30_000
    do {
      signal.throwIfAborted()
      const state = await wakePdf(api, api.docInspect())
      const doc = state.documents.find(d => d.active && d.name === name && d.pages)
      if (doc) return { id: doc.doc, warnings: state.active.page_errors.map(e => e.error) }
      if (state.password_prompt) throw new Error('Password-protected PDF')
      if (Date.now() >= deadline) throw new Error(state.notice || 'Could not open PDF')
      await new Promise(resolve => setTimeout(resolve, 100))
    } while (true)
  }

  const base64 = new Uint8Array(bytes).toBase64()
  signal.throwIfAborted()
  if (engine === 'wordcraft') {
    const result = await api.execute('file.open', { path: name, data: base64 })
    if (result.path !== name || result.id == null || result.alreadyOpen) throw new Error('DOCX did not open')
    await api.execute('ui.backstage', { value: false })
    return { id: result.id, warnings: [] }
  }
  if (engine === 'gridcraft') {
    const result = await api.execute('file.open', { name, base64 })
    if (result.alreadyOpen || result.index == null) throw new Error('XLSX did not open')
    const active = (await api.uiInspect()).windows.find(w => w.active)
    if (active?.index !== result.index) throw new Error('Workbook not active')
    return { id: active.doc, warnings: result.warnings ?? [] }
  }
  // DeckCraft exposes a reusable tab index and a title, without a document ID.
  const result = await api.execute('file.openBytes', { name: name.slice(0, -5) + '-' + crypto.randomUUID().slice(0, 8) + '.pptx', data: base64 })
  if (result.lostSlides.length || result.damagedMedia.length) throw new Error('Presentation has missing slides or damaged media')
  const active = await activeDeck(api)
  if (active?.index !== result.document) throw new Error('Presentation not active')
  return { id: active.index, title: active.title, warnings: [...result.importWarnings, ...result.missingFonts] }
}

async function activeDeck(api) {
  return (await api.execute('file.list', {})).documents.find(d => d.active)
}

async function activeDocument(engine, api, opened) {
  if (engine === 'pdfcraft') {
    const state = await wakePdf(api, api.docInspect())
    const active = state.documents.find(d => d.active)
    if (active?.doc === opened.id) return { pages: active.pages, page: state.active.page }
  } else if (engine === 'deckcraft') {
    const active = await activeDeck(api)
    if (active?.index === opened.id && active.title === opened.title) return
  } else {
    const state = await api.uiInspect()
    const id = engine === 'wordcraft' ? state.document : state.windows.find(w => w.active)?.doc
    if (id === opened.id && id != null) return
  }
  throw new Error('The original document is no longer active')
}

// One iframe per file. The application's own AI can only use session.agent in opt-in agent mode.
export async function openEditor(container, file, {
  mode = 'editor', url, onSave = download, onDirty, signal: external,
} = {}) {
  if (!['editor', 'agent'].includes(mode)) throw new Error('Expected editor or agent mode')
  if (!(file instanceof File) || !file.size || file.size > 100 * 1024 * 1024) throw new Error('Expected a non-empty File up to 100 MiB')
  const ext = file.name.split('.').pop().toLowerCase()
  if (!Object.hasOwn(engines, ext) || !/^[^/\\\x00-\x1f]+\.[a-z]+$/i.test(file.name) || file.name.length > 255) {
    throw new Error('Expected a DOCX, XLSX, PPTX or PDF file')
  }
  const engine = engines[ext]
  const src = new URL(url ?? `/editors/${engine}/index.html`, location.href)
  if (!['https:', 'http:'].includes(src.protocol) || src.origin !== location.origin) throw new Error('Editor must be same-origin')
  src.search = engine === 'pdfcraft' ? '?host=parent&control=1' : '?host=parent'
  const controller = new AbortController()
  const signal = external ? AbortSignal.any([external, controller.signal]) : controller.signal
  signal.throwIfAborted()
  const bytes = await file.arrayBuffer()
  const magic = new TextDecoder().decode(bytes.slice(0, 4))
  if (magic !== (ext === 'pdf' ? '%PDF' : 'PK\x03\x04')) throw new Error('Invalid or encrypted document')
  if (!container.isConnected) throw new Error('Mount the container before opening')
  signal.throwIfAborted()

  const frame = document.createElement('iframe')
  frame.title = file.name
  frame.style.cssText = 'display:block;width:100%;height:100%;border:0'
  frame.src = src.href
  const ready = Promise.withResolvers()
  let pending, expiredCopy, busy = false, uncertain = false
  const close = () => controller.abort()
  signal.addEventListener('abort', () => frame.remove(), { once: true })
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || !frame.contentWindow || event.source !== frame.contentWindow) return
    const data = event.data
    if (data?.type === engine + ':ready') ready.resolve()
    if (data?.type === engine + ':failed') ready.reject(new Error(data.error || 'Editor failed'))
    if (data?.type === engine + ':dirty' && typeof data.dirty === 'boolean') onDirty?.(data.dirty)
    if (data?.type !== engine + ':save' || !(data.bytes instanceof ArrayBuffer) || !data.bytes.byteLength || typeof data.name !== 'string') return
    if (expiredCopy === data.name) return
    if (pending && (data.name === pending.name || (ext === 'pdf' && data.saveAs && /\.pdf$/i.test(data.name)))) pending.resolve(data)
    else onSave(new File([data.bytes], data.name), { saveAs: data.saveAs })
  }, { signal })

  try {
    container.append(frame)
    await until(ready.promise, signal, 90_000, 'Editor unavailable. Check ' + src.pathname)
    const api = frame.contentWindow[engine]
    if (typeof api?.execute !== 'function') throw new Error('Editor control API unavailable')
    const opened = await until(openFile(engine, api, frame, file.name, bytes, signal), signal, 60_000, 'Open timed out')
    const execute = (command, params = {}) => {
      if (engine === 'wordcraft' || engine === 'gridcraft') return api.request('engine.execute', { doc: opened.id, command, params })
      const response = api.execute(command, params)
      return engine === 'pdfcraft' ? wakePdf(api, response) : response
    }

    async function run(operation) {
      signal.throwIfAborted()
      if (uncertain) throw new Error('Check the last command and save manually in the editor before reopening')
      if (busy) throw new Error('Another editor command is running')
      if (frame.contentWindow?.[engine] !== api) throw new Error('Editor disconnected')
      busy = true
      frame.inert = true
      try {
        const state = await until(activeDocument(engine, api, opened), signal, 30_000, 'Could not verify active document')
        signal.throwIfAborted()
        return await until(operation({ api, state, execute }), signal, 40_000, 'Command timed out. Check the document before retrying.')
      } catch (error) {
        // The upstream command queue may still apply an edit when a hidden tab becomes visible.
        if (error.name === 'TimeoutError' || /did not answer|timed out/i.test(error.message)) {
          uncertain = true
          throw new Error('Command outcome unknown. Check the document and save manually before reopening. ' + error.message, { cause: error })
        }
        throw error
      } finally {
        frame.inert = false
        busy = false
      }
    }

    async function saveCopy() {
      if (ext === 'xlsx' || ext === 'pptx') {
        const result = await execute('file.saveBytes', { format: ext })
        const buffer = Uint8Array.fromBase64(result.base64 ?? result.data)
        if (!buffer.length || buffer.length !== result.bytes) throw new Error('Incomplete file')
        return new File([buffer], file.name, { type: file.type })
      }
      // Word reports the host event separately from the command. Correlate by a unique copy name.
      const name = ext === 'docx' ? `copy-${crypto.randomUUID()}.docx` : file.name
      pending = { ...Promise.withResolvers(), name }
      try {
        const [result, saved] = await until(Promise.all([
          execute('file.save', ext === 'docx' ? { path: name, copy: true } : {}),
          pending.promise,
        ]), signal, 35_000, 'No saved file received')
        if (ext === 'docx' && (result.downloaded !== name || result.bytes !== saved.bytes.byteLength)) throw new Error('Incomplete DOCX')
        return new File([saved.bytes], ext === 'pdf' ? saved.name : file.name, { type: file.type })
      } finally {
        if (ext === 'docx') expiredCopy = name
        pending = null
      }
    }

    return {
      close, warnings: opened.warnings.map(value => typeof value === 'string' ? value : JSON.stringify(value)),
      agent: mode === 'agent' ? createAgent(engine, run) : undefined,
      undo: () => run(() => execute('edit.undo')),
      save: () => run(saveCopy),
    }
  } catch (error) {
    close()
    throw error
  }
}
