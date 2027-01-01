const fs = require('node:fs/promises'),
  fsSync = require('node:fs'),
  os = require('node:os'),
  path = require('node:path')
const { _electron } = require('playwright-core')
const { launch } = require('./launch.cjs')
const test = require('node:test'),
  assert = require('node:assert/strict')
const portable = require('../app/portable.cjs')

// A program folder with a dummy executable and a separate system data
// folder, so the choice that portable.userData() makes can be observed.
async function placed(t, run) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-portable-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const program = path.join(root, 'program'),
    system = path.join(root, 'system')
  await fs.mkdir(program)
  await fs.writeFile(path.join(program, 'TypeMD.exe'), '')
  const app = {
    getPath: (name) =>
      name === 'exe' ? path.join(program, 'TypeMD.exe') : system,
    commandLine: { hasSwitch: () => false },
  }
  await run({ program, system, app })
}

test('a writable data folder beside the executable becomes the data folder', async (t) => {
  await placed(t, async ({ program, system, app }) => {
    const settled = { dir: system, portable: false }
    // Installed copies have no such folder, and a file of that name is not
    // one.
    assert.deepEqual(portable.userData(app), settled)
    await fs.writeFile(path.join(program, 'data'), '')
    assert.deepEqual(portable.userData(app), settled)
    await fs.rm(path.join(program, 'data'))
    await fs.mkdir(path.join(program, 'data'))
    const data = path.join(program, 'data')
    assert.deepEqual(portable.userData(app), { dir: data, portable: true })
    // Only the probe came and went.
    assert.deepEqual(await fs.readdir(data), [])
  })
})

test('a read-only data folder or an explicit data folder keeps the system one', async (t) => {
  await placed(t, async ({ program, system, app }) => {
    const settled = { dir: system, portable: false }
    await fs.mkdir(path.join(program, 'data'))
    const write = fsSync.writeFileSync
    fsSync.writeFileSync = () => {
      throw Error('EACCES')
    }
    try {
      assert.deepEqual(portable.userData(app), settled)
    } finally {
      fsSync.writeFileSync = write
    }
    // --user-data-dir is an explicit choice, and the test harness relies
    // on it.
    app.commandLine.hasSwitch = (name) => name === 'user-data-dir'
    assert.deepEqual(portable.userData(app), settled)
  })
})

test('the About box names the data folder in use', async (t) => {
  const { win, app, action, root, err } = await launch(
    t,
    '关于.md',
    '# 关于\n\n正文',
  )
  const dataDir = await app.evaluate(({ app }) => app.getPath('userData'))
  // A CI runner hands out the temp folder under an 8.3 short name.
  assert.equal(await fs.realpath(dataDir), await fs.realpath(root))
  await action('about')
  const line = win.locator('dialog[open] .aboutData')
  await line.waitFor()
  assert.equal(await line.textContent(), '数据目录：' + dataDir)
  assert.deepEqual(err, [])
})

// Set TYPEMD_PORTABLE_DIR to an extracted portable copy to run this against
// the real executable; the harness always passes --user-data-dir, which is
// exactly what a portable copy must ignore, so it launches by hand.
test(
  'the packaged portable copy keeps its data beside the executable',
  {
    skip: !process.env.TYPEMD_PORTABLE_DIR,
  },
  async (t) => {
    const folder = path.resolve(process.env.TYPEMD_PORTABLE_DIR),
      data = path.join(folder, 'data')
    const app = await _electron.launch({
      executablePath: path.join(folder, 'TypeMD.exe'),
      args: ['--typemd-no-auto-update'],
      timeout: 30000,
    })
    t.after(() => app.evaluate(({ app }) => app.exit(0)).catch(() => {}))
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), data)
    const win = await app.firstWindow()
    await win.waitForSelector('.cm-content')
    await win.evaluate(() =>
      window.dispatchEvent(
        new CustomEvent('action', { detail: { name: 'about' } }),
      ),
    )
    await win.locator('dialog[open] .aboutData').waitFor()
    assert.match(
      await win.locator('dialog[open] .aboutData').textContent(),
      /便携模式/,
    )
    const log = path.join(
      'logs',
      new Date().toISOString().slice(0, 10) + '.log',
    )
    for (const end = Date.now() + 8000; Date.now() < end;) {
      if (
        (
          await fs.readFile(path.join(data, log), 'utf8').catch(() => '')
        ).includes('"portable":true')
      )
        break
      await new Promise((ok) => setTimeout(ok, 100))
    }
    assert.match(
      await fs.readFile(path.join(data, log), 'utf8'),
      /"portable":true/,
    )
  },
)
