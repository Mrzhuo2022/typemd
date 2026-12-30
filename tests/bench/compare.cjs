const { execFileSync } = require('node:child_process')
const fs = require('node:fs'),
  path = require('node:path')
const full = process.argv[2] === '--full'
const apps = process.argv.slice(full ? 3 : 2).map((p) => fs.realpathSync(p))
if (apps.length !== 2)
  throw Error('Provide the previous and current executables')
function run(script, which, round, hardware = false) {
  const results = execFileSync(
    process.execPath,
    [path.join(__dirname, script + '.cjs')],
    {
      env: {
        ...process.env,
        TYPEMD_BENCH_JSON: '1',
        TYPEMD_BENCH_HARDWARE: hardware ? '1' : '0',
        TEST_EXECUTABLE: apps[which],
      },
      encoding: 'utf8',
      windowsHide: true,
      timeout: 90000,
    },
  )
  const rows = results
    .split(/\r?\n/)
    .filter((s) => s.startsWith('{'))
    .map((s) => JSON.parse(s))
  if (rows.length !== (script === 'performance' ? 2 : 1))
    throw Error(results.slice(-1000))
  for (const row of rows) {
    console.log(JSON.stringify({ which, round, script, hardware, ...row }))
  }
}
for (let round = 1; round <= 3; round++)
  for (const which of round === 2 ? [1, 0] : [0, 1]) {
    run('performance', which, round)
    if (which === 1) run('navigation-bench', which, round)
  }
for (let round = 1; round <= 3; round++) {
  for (const which of round === 2 ? [1, 0] : [0, 1]) {
    run('typing-bench', which, round)
    run('typing-bench', which, round, true)
    run('media-bench', which, round)
  }
}
if (full) {
  for (const script of ['wheel-bench', 'draft-bench']) {
    for (let round = 1; round <= 3; round++) {
      for (const which of round === 2 ? [1, 0] : [0, 1]) {
        run(script, which, round)
        if (script === 'wheel-bench') run(script, which, round, true)
      }
    }
  }
}
