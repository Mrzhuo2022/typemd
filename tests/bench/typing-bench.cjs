const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises'),
  path = require('node:path')
const { launch } = require('../launch.cjs')
test('document switching and typing on a long note', async (t) => {
  const dir = await fs.mkdtemp(
    path.join(require('node:os').tmpdir(), 'typemd-switch-'),
  )
  if (process.env.TYPEMD_BENCH_HARDWARE === '1')
    await fs.writeFile(path.join(dir, 'render-mode.txt'), '硬件加速')
  const { app, win, action, press, err, root } = await launch(
    t,
    'small.md',
    '# 首页\n\n普通正文',
    dir,
  )
  t.after(() =>
    fs
      .rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 })
      .catch(() => {}),
  )
  const row =
    '走过 **山路**，在桥上看水流过。`latency` 和 [链接](https://example.org)。'
  const note = Array.from(
    { length: 2400 },
    (_, i) => '## 第 ' + i + ' 节\n\n' + (row + '\n\n').repeat(18),
  ).join('')
  const long = path.join(root, 'long.md')
  await fs.writeFile(long, note)
  const points = []
  async function sample() {
    const mem = await app.evaluate(({ app }) =>
      app
        .getAppMetrics()
        .map((p) => [p.type, Math.round(p.memory.privateBytes / 1024)]),
    )
    const js = await win.evaluate(() =>
      Math.round(performance.memory.usedJSHeapSize / 1048576),
    )
    points.push({
      total: mem.reduce((a, b) => a + b[1], 0),
      js,
      ...Object.fromEntries(mem),
    })
  }
  const open = async (file) => {
    await action('open', path.join(root, file))
    await win.waitForFunction(
      (f) => document.querySelector('#title').innerText.includes(f),
      file,
    )
    await win.waitForFunction(
      (big) =>
        document.querySelectorAll('.heading').length > 5 === big &&
        document.querySelectorAll('.heading').length > 0,
      file === 'long.md',
    )
    await win.waitForTimeout(380)
  }
  await win.waitForTimeout(900)
  await sample()
  for (let i = 0; i < 3; i++) {
    await open('long.md')
    await sample()
    await open('small.md')
    await sample()
  }
  await open('long.md')
  await press('Control+End')
  await win.waitForTimeout(600)
  await sample()
  await win.evaluate(() => {
    const keys = [],
      moves = []
    window.measure = { keys, moves }
    let start = 0
    document.addEventListener(
      'keydown',
      (e) => {
        start = performance.now()
        const group = e.key === 'x' ? keys : moves
        const t = start
        requestAnimationFrame(() => group.push(performance.now() - t))
      },
      true,
    )
  })
  for (const key of ['x', 'ArrowLeft'])
    for (let i = 0; i < 60; i++) {
      await press(key)
      await win.waitForTimeout(17)
    }
  await win.waitForTimeout(2300)
  await sample()
  const timing = await win.evaluate(() =>
    Object.entries(window.measure).map(([name, x]) => {
      x.sort((a, b) => a - b)
      return [
        name,
        x.length,
        ...[0.5, 0.95, 1].map(
          (f) => +x[Math.ceil(f * x.length) - 1]?.toFixed(1),
        ),
      ]
    }),
  )
  const scroll = await win.evaluate(async () => {
    const area = document.querySelector('.cm-scroller')
    const next = () => new Promise((resolve) => requestAnimationFrame(resolve))
    let prev = await next()
    const frames = []
    const start = area.scrollTop
    for (let i = 0; i < 100; i++) {
      area.scrollTop -= 100
      const now = await next()
      frames.push(now - prev)
      prev = now
    }
    frames.sort((a, b) => a - b)
    return {
      distance: Math.round(start - area.scrollTop),
      p50: +frames[49].toFixed(1),
      p95: +frames[94].toFixed(1),
      p99: +frames[98].toFixed(1),
      max: +frames[99].toFixed(1),
      over10: frames.filter((n) => n > 10).length,
      over25: frames.filter((n) => n > 25).length,
    }
  })
  const accelerated = await app.evaluate(({ app }) =>
    app.isHardwareAccelerationEnabled(),
  )
  assert.ok(scroll.distance > 9000)
  assert.deepEqual(
    timing.map((a) => a[1]),
    [60, 60],
  )
  console.log(
    JSON.stringify({
      bytes: Buffer.byteLength(note),
      points,
      timing,
      scroll,
      accelerated,
    }),
  )
  assert.deepEqual(err, [])
})
