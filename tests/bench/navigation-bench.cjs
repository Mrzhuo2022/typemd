const { launch } = require('../launch.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const { performance } = require('node:perf_hooks')
test('navigation on 8000 titles with generated contents', async (t) => {
  const source =
    '# 长篇\n\n[TOC]\n\n' +
    Array.from(
      { length: 8000 },
      (_, i) =>
        (i % 10 ? '### ' : '## ') +
        '小节 ' +
        (i + 1) +
        '\n\n这里有一些 **文字** 和 `代码`。\n\n',
    ).join('')
  const { app, win, press, ms, err } = await launch(t, '长篇.md', source)
  win.setDefaultTimeout(20000)
  const start = performance.now()
  await win.waitForSelector('.toc button')
  const nodes = await win.evaluate(() => ({
    outline: document.querySelectorAll('.heading').length,
    toc: document.querySelectorAll('.toc button').length,
    dom: document.querySelectorAll('*').length,
  }))
  const ready = Math.round(performance.now() - start) + ms
  await win.waitForTimeout(500)
  const mem = await app.evaluate(({ app }) =>
    Math.round(
      app
        .getAppMetrics()
        .filter((p) => p.type === 'Tab')
        .reduce((a, b) => a + b.memory.privateBytes, 0) / 1024,
    ),
  )
  await win.evaluate(() => {
    window.keyTimes = []
    let pos = 0
    const area = document.querySelector('.cm-content')
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'x') pos = performance.now()
      },
      true,
    )
    new MutationObserver(() => {
      if (pos) {
        window.keyTimes.push(performance.now() - pos)
        pos = 0
      }
    }).observe(area, { childList: true, subtree: true, characterData: true })
  })
  for (let i = 0; i < 20; i++) {
    await press('x')
    await win.waitForTimeout(35)
  }
  const times = await win.evaluate(() => window.keyTimes)
  assert.equal(times.length, 20)
  times.sort((a, b) => a - b)
  await win.waitForTimeout(900)
  const last = performance.now()
  await press('Control+End')
  await win.waitForFunction(
    () =>
      document.querySelector('.heading.current')?.textContent === '小节 8000',
    null,
    { timeout: 20000 },
  )
  const result = {
    bytes: Buffer.byteLength(source),
    ready,
    nodes,
    rendererPrivateMiB: mem,
    inputMedian: times[10].toFixed(1),
    inputP95: times[18].toFixed(1),
    endJump: Math.round(performance.now() - last),
  }
  console.log(process.env.TYPEMD_BENCH_JSON ? JSON.stringify(result) : result)
  assert.deepEqual(err, [])
})
