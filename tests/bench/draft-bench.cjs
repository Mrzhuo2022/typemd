const { launch } = require('../launch.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')

// Scroll across the 1.8s backup timer. Aggregate private bytes across the
// application every 25ms, then check the actual contents of the draft.
test('recovery snapshot while scrolling through a long article', async (t) => {
  const row =
    '过了溪边的石桥，回头看见 **松林** 里升起晨雾。带上 [地图](map.md) 和 `GPS`。\n\n'
  const note = '# 行程\n\n' + row.repeat(105000)
  const { app, win, press, root, err } = await launch(t, '长文备份.md', note)
  await win.waitForFunction(() => document.querySelectorAll('.bold').length > 0)
  await win.waitForTimeout(1300)
  await press('Control+End')
  await win.waitForTimeout(350)
  await win.keyboard.insertText('新的记录')
  await win.waitForTimeout(1050)
  const [memory, frames] = await Promise.all([
    app.evaluate(async ({ app }) => {
      const samples = []
      const start = performance.now()
      do {
        const total = app
          .getAppMetrics()
          .reduce((n, p) => n + p.memory.privateBytes, 0)
        samples.push(Math.round(total / 1024))
        await new Promise((resolve) => setTimeout(resolve, 25))
      } while (performance.now() - start < 1900)
      return {
        before: samples[0],
        peak: Math.max(...samples),
        after: samples.at(-1),
        samples: samples.length,
      }
    }),
    win.evaluate(async () => {
      const el = document.querySelector('.cm-scroller')
      const values = []
      const next = () =>
        new Promise((resolve) => requestAnimationFrame(resolve))
      const start = await next(),
        position = el.scrollTop
      let last = start
      while (last - start < 1900) {
        el.scrollTop -= 50
        const now = await next()
        values.push(now - last)
        last = now
      }
      values.sort((a, b) => a - b)
      const pct = (q) => +values[Math.ceil(values.length * q) - 1].toFixed(1)
      return {
        count: values.length,
        distance: Math.round(position - el.scrollTop),
        p95: pct(0.95),
        p99: pct(0.99),
        max: pct(1),
        over25: values.filter((v) => v > 25).length,
      }
    }),
  ])
  const dir = path.join(root, 'drafts')
  const draft = (await fs.readdir(dir)).find((f) => f.endsWith('.json'))
  assert.ok(draft, 'backup did not complete within measurement window')
  assert.ok(
    JSON.parse(await fs.readFile(path.join(dir, draft), 'utf8')).text ===
      note + '新的记录',
  )
  assert.ok(frames.distance > 2000)
  assert.deepEqual(err, [])
  console.log(
    JSON.stringify({ bytes: Buffer.byteLength(note), memory, frames }),
  )
})
