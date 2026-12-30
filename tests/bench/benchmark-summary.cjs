const fs = require('node:fs')
const assert = require('node:assert/strict')
const source = fs.readFileSync(process.argv[2], 'utf8').trim()
const full = /^\{\s*"versions"/.test(source) ? JSON.parse(source) : null
const rows = full
  ? full.results.slice()
  : source.split(/\r?\n/).map((s) => JSON.parse(s))
const labels = full?.versions ?? ['previous', 'current']
if (full)
  for (const [key, script] of [
    ['wheel', 'wheel-bench'],
    ['draft', 'draft-bench'],
  ]) {
    for (const { version, round, result } of full[key] || []) {
      rows.push({
        script,
        round,
        ...result,
        which: labels.indexOf(version),
        hardware: result.accelerated || false,
      })
    }
  }
const output = []
function show(label, script, hardware, filter, columns) {
  const groups = labels.map((name, i) =>
    rows.filter(
      (r) =>
        r.which === i &&
        r.script === script &&
        r.hardware === hardware &&
        filter(r),
    ),
  )
  if (groups.every((g) => !g.length)) return
  for (const group of groups)
    assert.deepEqual(
      group.map((r) => r.round).sort(),
      [1, 2, 3],
      label + ' needs three complete runs of each version',
    )
  const table = {}
  for (const [key, read] of Object.entries(columns)) {
    const values = groups.map((g) => g.map(read).sort((a, b) => a - b)[1])
    assert.ok(values.every(Number.isFinite))
    table[key] = {
      [labels[0]]: values[0],
      [labels[1]]: values[1],
      变化: +(values[1] - values[0]).toFixed(1),
    }
  }
  output.push({ label, table })
}
for (const lines of [43, 63001])
  show(lines + ' 行', 'performance', false, (r) => r.lines === lines, {
    '私有内存 MiB': (r) => r.mem.reduce((n, p) => n + p[2], 0),
    '正文更新 P95 ms': (r) => r.measure.dom[1],
    '按键至动画帧 P95 ms': (r) => r.measure.frame[1],
  })
for (const hw of [false, true]) {
  const label = hw ? '硬件加速' : '省内存'
  show(label + ' · 多次切换长文', 'typing-bench', hw, () => true, {
    '首开短文 MiB': (r) => r.points[0].total,
    '第四次长文 MiB': (r) => r.points[7].total,
    '编辑后 MiB': (r) => r.points[8].total,
    '按键至动画帧 P95 ms': (r) => r.timing[0][3],
    '滚动 P95 ms': (r) => r.scroll.p95,
    '滚动 P99 ms': (r) => r.scroll.p99,
  })
  show(label + ' · 滚轮', 'wheel-bench', hw, () => true, {
    'P95 ms': (r) => r.p95,
    'P99 ms': (r) => r.p99,
    '超过 25 ms 次数': (r) => r.over25,
  })
}
show('图片预览', 'media-bench', false, () => true, {
  '第一篇 MiB': (r) => r.samples[2].total,
  '第二篇 MiB': (r) => r.samples[3].total,
})
show('备份期间滚动', 'draft-bench', false, () => true, {
  '备份前 MiB': (r) => r.memory.before,
  '采样峰值 MiB': (r) => r.memory.peak,
  '峰值增量 MiB': (r) => r.memory.peak - r.memory.before,
  'P95 ms': (r) => r.frames.p95,
  'P99 ms': (r) => r.frames.p99,
  '最长间隔 ms': (r) => r.frames.max,
})
assert.ok(output.length, 'No comparable data')
console.log('三轮中位数，变化为新版减旧版')
for (const { label, table } of output) {
  console.log(label)
  console.table(table)
}
