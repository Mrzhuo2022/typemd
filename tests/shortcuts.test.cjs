const { launch } = require('./launch.cjs')
const assert = require('node:assert/strict')
const test = require('node:test')
test('shortcut editor rejects collisions, updates toolbar, suppresses old binding, supports clear and reset', async (t) => {
  const { press, win, action, until, read, err } = await launch(
    t,
    '键盘.md',
    '河流',
  )
  await action('toolbar')
  await action('keys')
  const key = win.locator('[data-key-id=bold] .keyRecord')
  await win.getByPlaceholder('搜索命令或快捷键').fill('加粗')
  await key.click()
  await press('Control+s')
  await win.locator('.keyHint.conflict').waitFor()
  assert.match(await win.locator('.keyHint').innerText(), /保存/)
  await press('Control+Shift+b')
  assert.match(await key.innerText(), /B$/)
  await press('Escape')
  assert.match(
    await win.locator('#tools [data-action=bold]').getAttribute('title'),
    /Shift\+B|⇧B/,
  )
  await press('Control+a')
  await press('Control+b')
  await press('Control+Shift+b')
  await press('Control+s')
  await until('键盘.md', '**河流**')
  await action('keys')
  await key.click()
  await press('Delete')
  assert.equal(await key.innerText(), '未设置')
  await win.locator('[data-key-id=bold] .keyReset').click()
  await press('Escape')
  await press('Control+b')
  await press('Control+s')
  await win.waitForFunction(
    () => !document.getElementById('title').textContent.includes('●'),
  )
  assert.equal(await read('键盘.md'), '河流')
  assert.deepEqual(err, [])
})
test('new windows share saved bindings, switch by keyboard and retain unsaved work', async (t) => {
  const { app, press, win, action, err } = await launch(t, '窗口.md', '原内容')
  await action('keys')
  const key = win.locator('[data-key-id=stats] .keyRecord')
  await key.click()
  await press('Control+Shift+j')
  await press('Escape')
  await win.locator('.cm-content').focus()
  await press('Control+End')
  await win.keyboard.insertText('尚未保存')
  const next = app.waitForEvent('window')
  await action('window')
  const second = await next
  await second.waitForSelector('.cm-content')
  await second.keyboard.press(
    process.platform === 'darwin' ? 'Meta+Shift+j' : 'Control+Shift+j',
  )
  await second.waitForSelector('dialog[open] .counterTable', { timeout: 4000 })
  await second.keyboard.press('Escape')
  if (process.platform === 'darwin')
    await second.keyboard.press('Meta+Backquote')
  else await second.keyboard.press('Control+Tab')
  await win.waitForFunction(() => document.hasFocus(), null, { timeout: 3500 })
  assert.match(await win.locator('.cm-content').innerText(), /尚未保存/)
  assert.deepEqual(err, [])
})
