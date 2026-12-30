const { launch } = require('./launch.cjs')
const test = require('node:test'),
  assert = require('node:assert/strict')
test('spellcheck defaults off, accepts only installed engine languages, skips source and code, provides native context actions', async (t) => {
  const { app, win, action, err } = await launch(
    t,
    '词典.md',
    '# 测试\n\nExample `someCode`\n\n~~~js\nconst test = 3\n~~~\n',
  )
  const enabled = () =>
    app.evaluate(({ session }) =>
      session.defaultSession.isSpellCheckerEnabled(),
    )
  const active = () =>
    win.locator('.cm-content').evaluate((el) => el.spellcheck)
  assert.equal(await enabled(), false)
  assert.equal(await active(), false)
  await app.evaluate(({ session }) =>
    session.defaultSession.setSpellCheckerDictionaryDownloadURL(
      'http://127.0.0.1:1/',
    ),
  )
  await win.locator('#statusLeft [data-action="spellcheck"]').click()
  const code = process.platform === 'darwin' ? 'system' : 'en-US'
  await win.getByLabel('检查语言').selectOption(code)
  await win.locator('dialog .primary').click()
  await win.waitForFunction(
    () => document.querySelector('.cm-content').spellcheck,
  )
  assert.equal(await enabled(), true)
  assert.equal(
    await win
      .locator('.inlineCode')
      .first()
      .evaluate((el) => el.spellcheck),
    false,
  )
  assert.equal(
    await win
      .locator('.fenced')
      .last()
      .evaluate((el) => el.spellcheck),
    false,
  )
  await action('source')
  assert.equal(await active(), false)
  await action('source')
  assert.equal(await active(), true)
  if (process.platform !== 'darwin') {
    assert.deepEqual(
      await app.evaluate(({ session }) =>
        session.defaultSession.getSpellCheckerLanguages(),
      ),
      ['en-US'],
    )
    const result = await app.evaluate(({ Menu, BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0].webContents
      const build = Menu.buildFromTemplate,
        replace = wc.replaceMisspelling
      let called = ''
      try {
        wc.replaceMisspelling = (value) => (called = value)
        Menu.buildFromTemplate = (items) => ({
          popup() {
            items[0].click()
            items.find((i) => i.label === '加入词典').click()
          },
        })
        wc.emit(
          'context-menu',
          {},
          {
            isEditable: true,
            misspelledWord: 'Testtypemd',
            dictionarySuggestions: ['TestTypeMD'],
          },
        )
        return called
      } finally {
        Menu.buildFromTemplate = build
        wc.replaceMisspelling = replace
      }
    })
    assert.equal(result, 'TestTypeMD')
  }
  await action('spellcheck')
  if (process.platform !== 'darwin') {
    await win.locator('dialog summary').click()
    await win.getByLabel('移除 Testtypemd').click()
    await win.waitForSelector('.spellWords button', { state: 'detached' })
  }
  await win.getByLabel('检查语言').selectOption('')
  await win.locator('dialog .primary').click()
  await win.waitForFunction(
    () => !document.querySelector('.cm-content').spellcheck,
  )
  assert.equal(await enabled(), false)
  assert.deepEqual(err, [])
})
