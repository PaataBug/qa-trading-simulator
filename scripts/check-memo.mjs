import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const manifest = JSON.parse(readFileSync('docs/memo-inputs.json'))
for (const file of [
  'src/release.json',
  'src/review-copy.json',
  'src/history.json',
  'docs/Release-decision.pdf',
  'scripts/memo.py',
]) {
  const data = readFileSync(file)
  assert.equal(
    createHash('sha256')
      .update(
        file.endsWith('.pdf') ? data : data.toString().replace(/\r\n/g, '\n'),
      )
      .digest('hex'),
    manifest[file],
    file + ' changed. Reconcile the memo and regenerate before building.',
  )
}
