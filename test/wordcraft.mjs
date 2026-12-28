import assert from 'node:assert/strict'
import { NS_REL, NS_W, rels, types, zip } from './fixtures.mjs'

function docx(body, parts, image = false) {
  const entries = Object.entries(parts)
  return zip({
    '[Content_Types].xml': types([], [
      ['/word/document.xml', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'],
      ...entries.map(([ext, [type]]) => [`/word/content.${ext}`, type]),
    ]),
    '_rels/.rels': rels([['doc', 'officeDocument', 'word/document.xml']]),
    'word/_rels/document.xml.rels': rels([
      ...entries.map(([ext]) => [ext, 'aFChunk', `content.${ext}`]),
      ...(image ? [['pic', 'image', 'media/missing.png']] : []),
    ]),
    'word/document.xml': `<w:document xmlns:w="${NS_W}" xmlns:r="${NS_REL}" xmlns:v="urn:schemas-microsoft-com:vml">
      <w:body>${body}<w:sectPr/></w:body>
    </w:document>`,
    ...Object.fromEntries(entries.map(([ext, [, content]]) => [`word/content.${ext}`, content])),
  })
}

export function checkWordcraft(open) {
  const bytes = docx(`
    <w:p><w:r><w:t>Before</w:t></w:r></w:p>
    <w:altChunk r:id="html"/><w:altChunk r:id="txt"/><w:altChunk r:id="rtf"/><w:altChunk r:id="mht"/>
    <w:p><w:r><w:t>After</w:t></w:r></w:p>
    <w:p><w:r><w:t>W</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:w w:val="200"/></w:rPr><w:t>W</w:t></w:r></w:p>`, {
    html: ['text/html', '<html><body><p>Embedded</p></body></html>'],
    txt: ['text/plain', 'Plain'],
    rtf: ['application/rtf', '{\\rtf1\\ansi Rich}'],
    mht: ['message/rfc822', 'MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="b"\r\n\r\n--b\r\nContent-Type: text/html\r\n\r\n<p>Archive</p>\r\n--b--\r\n'],
  })
  const doc = open(bytes)
  try {
    const meta = JSON.parse(doc.metadata())
    const runs = JSON.parse(doc.pageText(0))
    for (const text of [meta.text, runs.map(run => run.text).join('')]) {
      assert.match(text, /Before\s*Embedded\s*Plain\s*Rich\s*Archive\s*After/)
    }
    assert.ok(!meta.warnings.some(warning => /picture|embedded content/i.test(warning)))
    const widths = runs.filter(run => run.text === 'W').map(run => run.width)
    assert.equal(widths.length, 2)
    assert.ok(widths[0] > 0 && Math.abs(widths[1] / widths[0] - 2) < 0.01, 'w:w scales selectable text width')
  } finally {
    doc.free()
  }

  const partial = open(docx(`
    <w:altChunk r:id="bin"/>
    <w:p><w:r><w:t>Still visible</w:t><w:pict><v:shape id="s" style="width:50pt;height:50pt">
      <v:imagedata r:id="pic"/></v:shape></w:pict></w:r></w:p>`, { bin: ['application/octet-stream', 'Unknown'] }, true))
  try {
    const { text, warnings } = JSON.parse(partial.metadata())
    assert.match(text, /Still visible/)
    assert.ok(warnings.some(warning => /picture/i.test(warning)), 'missing image warning')
    assert.ok(warnings.some(warning => /embedded content/i.test(warning)), 'unsupported chunk warning')
  } finally {
    partial.free()
  }

  const linked = open(docx('<w:altChunk r:id="html"/>', {
    html: ['text/html', '<p>Offline<img src="https://example.invalid/photo.png"></p>'],
  }))
  try {
    const { text, warnings } = JSON.parse(linked.metadata())
    assert.match(text, /Offline/)
    assert.ok(warnings.some(warning => /picture/i.test(warning)), 'external HTML picture warning')
  } finally {
    linked.free()
  }
}
