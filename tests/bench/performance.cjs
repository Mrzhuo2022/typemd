const { launch } = require('../launch.cjs')
const test = require('node:test'),
  assert = require('node:assert/strict')
for (const n of [1, 1500])
  test('interactive ' + n, async (t) => {
    const para =
      '这是一次 **中文输入** 和滚动测试。保留 `source` 和 [链接](https://example.org) 以便检查增量解析。'
    const text = Array.from(
      { length: n },
      (_, i) => '# 章节 ' + i + '\n\n' + (para + '\n\n').repeat(20),
    ).join('')
    const { app, win, press, ms, err } = await launch(t, 'perf.md', text)
    await win.waitForFunction(
      () => !document.getElementById('counts').textContent.startsWith('0'),
      {},
      { timeout: 20000 },
    )
    await win.waitForTimeout(1000)
    const mem = await app.evaluate(({ app }) =>
      app
        .getAppMetrics()
        .map((p) => [
          p.type,
          Math.round(p.memory.workingSetSize / 1024),
          Math.round(p.memory.privateBytes / 1024),
        ]),
    )
    await press('Control+End')
    await win.waitForTimeout(400)
    await win.waitForSelector('.bold', { timeout: 3000 })
    await win.evaluate(() => {
      window.perf = []
      const area = document.querySelector('.cm-content')
      let start = 0
      window.addEventListener(
        'keydown',
        (e) => {
          if (e.key === 'x') start = performance.now()
        },
        true,
      )
      new MutationObserver(() => {
        if (start) {
          const entry = { dom: performance.now() - start }
          const t = start
          window.perf.push(entry)
          requestAnimationFrame(() => (entry.frame = performance.now() - t))
          start = 0
        }
      }).observe(area, { subtree: true, characterData: true, childList: true })
    })
    for (let i = 0; i < 50; i++) {
      await press('x')
      await win.waitForTimeout(20)
    }
    await win.waitForTimeout(100)
    const measure = await win.evaluate(() => {
      const pick = (k) => {
        const values = window.perf.map((e) => e[k]).sort((a, b) => a - b)
        return [values[25], values[47], values.at(-1)].map(
          (x) => Math.round(x * 10) / 10,
        )
      }
      return {
        samples: window.perf.length,
        dom: pick('dom'),
        frame: pick('frame'),
        mounted: document.querySelectorAll('.cm-line').length,
      }
    })
    assert.equal(measure.samples, 50)
    assert.ok(measure.mounted < 300)
    assert.deepEqual(err, [])
    const result = {
      bytes: Buffer.byteLength(text),
      lines: text.split('\n').length,
      startup: ms,
      mem,
      measure,
      err,
    }
    console.log(process.env.TYPEMD_BENCH_JSON ? JSON.stringify(result) : result)
  })
