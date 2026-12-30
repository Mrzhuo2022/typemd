const { launch } = require('./launch.cjs')
const test = require('node:test')
const path = require('node:path')
const fs = require('node:fs/promises')
const assert = require('node:assert/strict')
const text = require('./export-fixture.cjs')
test('render export specimens for visual inspection', async (t) => {
  const { win, action, saveTo, root, until, err } = await launch(
    t,
    '山径测绘手记.md',
    text,
  )
  const dir = path.resolve('.test-export', process.env.SAMPLE_NAME || 'current')
  await fs.mkdir(dir, { recursive: true })
  for (const [kind, end] of [
    ['docx', 'word/document.xml'],
    ['pdf', '%PDF'],
    ['html', '</html>'],
  ]) {
    const name = 'sample.' + kind
    await saveTo(name)
    await action(kind)
    await until(name, end)
    await fs.copyFile(path.join(root, name), path.join(dir, name))
  }
  assert.deepEqual(err, [])
})
