const test = require('node:test')
const assert = require('node:assert/strict')
const { launch } = require('../launch.cjs')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')

// Unlike the fixed-step rAF benchmark this delivers browser wheel input.
// The browser can coalesce wheel events. Record frame intervals separately
// from input dispatch, and keep the input count and distance in the report.
test('wheel input in a long mixed Markdown document', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-wheel-'))
  if (process.env.TYPEMD_BENCH_HARDWARE === '1')
    await fs.writeFile(path.join(dir, 'render-mode.txt'), '硬件加速')
  const para =
    '我们经过 **桥边** 时，还能听见水声。[随行笔记](https://example.org) 和 `code`。'
  const note = Array.from(
    { length: 2400 },
    (_, i) => '## 第 ' + i + ' 节\n\n' + (para + '\n\n').repeat(18),
  ).join('')
  const { win, app, err } = await launch(t, '滚轮.md', note, dir)
  t.after(() =>
    fs
      .rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      .catch(() => {}),
  )
  await win.waitForSelector('.heading')
  await win.waitForTimeout(700)
  const area = win.locator('.cm-scroller')
  const box = await area.boundingBox()
  await win.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6)
  await area.evaluate((el) => {
    const rec = (window.wheelSample = {
      frames: [],
      positions: [],
      wheels: 0,
      scrolls: 0,
      stop: false,
    })
    el.addEventListener(
      'wheel',
      () => {
        rec.wheels++
      },
      { passive: true },
    )
    el.addEventListener(
      'scroll',
      () => {
        rec.scrolls++
      },
      { passive: true },
    )
    const frame = (t) => {
      if (rec.wheels) {
        rec.frames.push(t)
        rec.positions.push(el.scrollTop)
      }
      if (!rec.stop) requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  })
  for (let n = 0; n < 100; n++) await win.mouse.wheel(0, 110)
  await win.waitForTimeout(160)
  const result = await area.evaluate((el) => {
    const r = window.wheelSample
    r.stop = true
    const last = r.positions.findIndex((p) => p === r.positions.at(-1))
    const gaps = r.frames
      .slice(1, last + 1)
      .map((v, i) => v - r.frames[i])
      .sort((a, b) => a - b)
    const pct = (q) => +gaps[Math.ceil(q * gaps.length) - 1]?.toFixed(1)
    return {
      distance: Math.round(el.scrollTop),
      wheels: r.wheels,
      scrolls: r.scrolls,
      frames: gaps.length,
      elapsedMs: +gaps.reduce((sum, n) => sum + n, 0).toFixed(1),
      over10: gaps.filter((v) => v > 10).length,
      p50: pct(0.5),
      p95: pct(0.95),
      p99: pct(0.99),
      max: pct(1),
      over25: gaps.filter((n) => n > 25).length,
    }
  })
  const accelerated = await app.evaluate(({ app }) =>
    app.isHardwareAccelerationEnabled(),
  )
  assert.ok(result.distance > 8000 && result.wheels > 0 && result.frames > 10)
  assert.deepEqual(err, [])
  console.log(
    JSON.stringify({ accelerated, bytes: Buffer.byteLength(note), ...result }),
  )
})
