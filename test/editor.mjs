// Real release editors, hosted beside the app. No AI account, network model or binary fixtures.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { parseEngines } from '../scripts/common.mjs'
import { FIXTURES, SAMPLE_TEXT } from './fixtures.mjs'
import { startServer } from './server.mjs'

const examples = {
  wordcraft: ['docx', 'replace_text', { find: SAMPLE_TEXT, replacement: 'Nuovo testo è pronto' }],
  gridcraft: ['xlsx', 'set_cell', { cell: 'A1', text: 'Nuovo testo è pronto' }],
  deckcraft: ['pptx', 'set_notes', { slide: 1, text: 'Nuovo testo è pronto' }],
  pdfcraft: ['pdf', 'insert_blank_page', {}],
}
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
const browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: 'msedge' }), args: ['--enable-unsafe-swiftshader'] })
const { server, port } = await startServer()

async function exerciseDemo(page) {
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.selectOption('#mode', 'agent')
  const load = async buffer => {
    await page.setInputFiles('#file', { name: 'Test.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer })
    await page.waitForFunction(() => window.artcraftAgent || document.querySelector('#status[data-error]'), null, { timeout: 90_000 })
    assert.equal(await page.textContent('#status'), 'Editor pronto')
  }
  await load(Buffer.from(FIXTURES.wordcraft()))
  await page.frameLocator('#editor iframe').locator('#wordcraft_canvas').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('manuale')
  await page.fill('input[name=find]', SAMPLE_TEXT)
  await page.fill('input[name=replacement]', 'agente')
  await page.click('#replace button')
  await page.waitForFunction(() => !document.querySelector('#save').disabled)
  assert.equal(await page.textContent('#status'), 'Sostituzioni effettuate (1)')
  const [copy] = await Promise.all([page.waitForEvent('download'), page.click('#save')])
  await page.waitForFunction(() => !document.querySelector('#file').disabled)
  page.once('dialog', dialog => dialog.accept())
  await load(await readFile(await copy.path()))
  const { text } = await page.evaluate(() => window.artcraftAgent.call('read_document'))
  assert.ok(text.includes('manuale') && text.includes('agente') && !text.includes(SAMPLE_TEXT), text)
  console.log('ok   demo DOCX: keyboard and agent edits persisted in one download')
}

try {
  for (const engine of parseEngines(process.argv.slice(2))) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', response => { if (response.status() >= 400) errors.push(response.status() + ' ' + response.url()) })
    page.on('console', message => { if (message.type() === 'error') console.error(engine, message.text().slice(0, 500)) })
    try {
      await page.goto(`http://127.0.0.1:${port}/`)
      const [ext, tool, args] = examples[engine]
      const result = await page.evaluate(async ({ ext, tool, args, bytes }) => {
        const { openEditor } = await import('/editor.js')
        const file = new File([new Uint8Array(bytes)], 'Prova.' + ext)
        const host = document.createElement('div')
        host.style.height = '750px'
        document.body.replaceChildren(host)
        const rejects = async fn => {
          try { await fn() } catch { return }
          throw new Error('Expected rejection')
        }
        await rejects(() => openEditor(host, file, { url: 'https://other.invalid/' }))
        await rejects(() => openEditor(host, new File([], file.name)))
        const open = f => openEditor(host, f, { mode: 'agent' })
        const read = async session => {
          if (ext === 'xlsx') {
            const cell = await session.agent.call('read_cell', { cell: 'A1' })
            if (Object.keys(cell).sort().join() !== 'cell,value') throw new Error('Unexpected cell metadata')
            return cell.value
          }
          const doc = await session.agent.call('read_document', {})
          if (ext === 'pdf') return doc.pages
          if (ext === 'pptx') {
            if (Object.keys(doc).join() !== 'slides' || Object.keys(doc.slides[0]).sort().join() !== 'notes,title') throw new Error('Unexpected slide metadata')
            return doc.slides[0].notes ?? ''
          }
          return doc.text
        }
        const session = await open(file)
        // An idle PDF must respond without any mouse or keyboard activity.
        if (ext === 'pdf') await new Promise(resolve => setTimeout(resolve, 750))
        if (!session.agent.tools.some(t => t.name === tool)) throw new Error('Tool missing from schema')
        await rejects(() => session.agent.call('file.save', {}))
        await rejects(() => session.agent.call(tool, { ...args, path: 'other' }))
        if (ext === 'xlsx') await rejects(() => session.agent.call(tool, { cell: 'A1', text: ' =1+1' }))
        if (ext === 'docx') {
          await rejects(() => session.agent.call(tool, { find: '', replacement: 'bad' }))
          await rejects(() => session.agent.call(tool, { find: 'a', replacement: 'a'.repeat(257) }))
        }
        const before = await read(session)
        await session.agent.call(tool, args)
        const edited = await read(session)
        await session.undo()
        const undone = await read(session)
        await session.agent.call(tool, args)
        const copy = await session.save()
        session.close()
        await rejects(() => session.agent.call(tool, args))
        if (host.childElementCount) throw new Error('Leaked frame')
        const second = await open(copy)
        const reopened = await read(second)
        if (ext === 'docx') {
          await second.agent.call('insert_text', { text: 'Inserimento manuale' })
          if (!(await read(second)).includes('Inserimento manuale')) throw new Error('Insertion failed')
          const api = host.querySelector('iframe').contentWindow.wordcraft
          await api.execute('file.new', {})
          await rejects(() => second.agent.call(tool, args))
          await rejects(() => second.save())
        }
        second.close()
        if (ext === 'docx') {
          const manual = await openEditor(host, file)
          if (manual.agent || !host.querySelector('iframe')) throw new Error('Wrong manual mode')
          const frame = host.querySelector('iframe')
          let calls = 0
          frame.contentWindow.wordcraft.request = async () => {
            calls++
            throw new Error('wordcraft did not answer engine.execute within 30 s')
          }
          await rejects(() => manual.undo())
          await rejects(() => manual.undo())
          if (calls !== 1) throw new Error('Retry after uncertain edit')
          manual.close()
        }
        return { before, edited, undone, reopened, original: [...new Uint8Array(await file.arrayBuffer())] }
      }, { ext, tool, args, bytes: [...FIXTURES[engine]()] })
      assert.deepEqual(result.original, [...FIXTURES[engine]()])
      assert.equal(result.undone, result.before, 'undo should restore the document')
      assert.equal(result.reopened, result.edited, 'reopening should retain the edit')
      if (ext === 'pdf') assert.equal(result.edited, result.before + 1)
      else {
        assert.match(result.edited, /Nuovo testo è pronto/)
        if (ext === 'docx') {
          assert.ok(result.before.includes(SAMPLE_TEXT))
          assert.ok(!result.edited.includes(SAMPLE_TEXT))
          assert.ok(result.reopened.includes('Second paragraph'))
        }
      }
      console.log('ok  ', engine, 'open, edit, undo, save copy and reopen')
      if (ext === 'docx') await exerciseDemo(page)
      assert.deepEqual(errors, [])
    } catch (error) {
      console.error('FAIL', engine, error)
      process.exitCode = 1
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
  server.close()
}
