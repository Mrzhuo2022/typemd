const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { launch } = require('../launch.cjs')
test('welcome, diagram and large local picture memory', async (t) => {
  const { app, win, action, root, err } = await launch(t)
  const samples = []
  async function sample(stage) {
    await win.waitForTimeout(1000)
    const mem = await app.evaluate(({ app }) =>
      app
        .getAppMetrics()
        .map((p) => [p.type, Math.round(p.memory.privateBytes / 1024)]),
    )
    const diagram = await win.locator('.diagram svg').count()
    samples.push({
      stage,
      diagram,
      total: mem.reduce((s, p) => s + p[1], 0),
      ...Object.fromEntries(mem),
    })
  }
  await sample('welcome')
  await win.locator('.cm-scroller').evaluate((el) => (el.scrollTop = 750))
  await win.waitForSelector('.diagram svg')
  await sample('diagram')
  // A 24-bit BMP fixture. Dimensions give rows aligned to 4 bytes.
  const width = 3000,
    height = 1800,
    size = width * height * 3
  const bytes = Buffer.alloc(size + 54)
  bytes.write('BM')
  for (const [offset, value] of [
    [2, bytes.length],
    [10, 54],
    [14, 40],
    [18, width],
    [22, height],
    [34, size],
  ])
    bytes.writeUInt32LE(value, offset)
  bytes.writeUInt16LE(1, 26)
  bytes.writeUInt16LE(24, 28)
  bytes.fill(178, 54)
  await fs.writeFile(path.join(root, 'large.bmp'), bytes)
  for (let n = 0; n < 2; n++) {
    const file = path.join(root, 'large' + n + '.md')
    await fs.writeFile(file, '# 大图 ' + n + '\n\n![图](large.bmp)\n\n正文')
    await action('open', file)
    await win.waitForFunction(
      (n) =>
        document.querySelector('#title').innerText.includes('large' + n) &&
        document.querySelector('.image img')?.naturalWidth === 3000,
      n,
    )
    await sample('picture' + n)
  }
  console.log(JSON.stringify({ samples }))
  assert.deepEqual(err, [])
})
