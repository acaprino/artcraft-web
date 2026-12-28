import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assertPreviewLock } from '../scripts/common.mjs'

test('adding the preview must preserve all upstream dependency versions', () => {
  const entry = (name, version) => `[[package]]\nname = "${name}"\nversion = "${version}"\n`
  const upstream = entry('png', '0.17.16') + entry('png', '0.18.1')
  const preview = entry('jcode_pdfcraft_preview', '0.1.0')
  assertPreviewLock('pdfcraft', upstream, upstream + preview)
  assert.throws(() => assertPreviewLock('pdfcraft', upstream, upstream.replace('0.18.1', '0.18.2') + preview), /png@0.18.1/)
  assert.throws(() => assertPreviewLock('pdfcraft', upstream, upstream + entry('extra', '1.0.0')), /extra@1.0.0/)
})
