const { launch } = require('./launch.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const settings = async ({ win, press, action }, pairs) => {
  await action('settings')
  for (const [name, value] of pairs)
    await win
      .getByLabel(name, { exact: true })
      .selectOption(JSON.stringify(value))
  await press('Escape')
}
test('independent horizontal code scrolling keeps text and tools in view and remains editable', async (t) => {
  const line = "const value = '" + 'xyz'.repeat(140) + "'"
  const raw =
    '# 编辑\n\n普通文字\n\n~~~js\n' +
    line +
    '\nshort\n~~~\n\n结尾\n\n~~~js\n' +
    line +
    '\n~~~'
  const ctx = await launch(t, '横向.md', raw)
  const { win, action, press, read, until, err } = ctx
  await action('jump', raw.indexOf(line))
  await win.getByLabel('代码工具', { exact: true }).first().click()
  await win.getByRole('menuitem', { name: '代码块自动换行' }).click()
  const wrap = win.locator('.codeScroll').first()
  await wrap.waitFor()
  assert.equal(await win.locator('.codeScroll').count(), 2)
  const left = () => wrap.evaluate((el) => el.scrollLeft)
  assert.ok(await wrap.evaluate((el) => el.scrollWidth > el.clientWidth * 2))
  const tool = win.locator('.codeLanguage').first()
  const start = await tool.boundingBox()
  await press('End')
  await win.waitForFunction(
    () => document.querySelector('.codeScroll').scrollLeft > 500,
    null,
    { timeout: 1600 },
  )
  assert.equal(
    await win.locator('.cm-scroller').evaluate((el) => el.scrollLeft),
    0,
  )
  assert.equal(
    await win
      .locator('.codeScroll')
      .last()
      .evaluate((el) => el.scrollLeft),
    0,
  )
  assert.equal((await tool.boundingBox()).x, start.x)
  await win.keyboard.insertText(' // changed')
  await press('Control+s')
  await until('横向.md', '// changed')
  assert.ok((await read('横向.md')) === raw.replace(line, line + ' // changed'))
  await press('Home')
  await win.waitForFunction(
    () => document.querySelector('.codeScroll').scrollLeft < 25,
    null,
    { timeout: 1500 },
  )
  assert.ok((await left()) < 25)
  await action('source')
  assert.equal(await win.locator('.codeScroll').count(), 0)
  await action('source')
  await wrap.waitFor()
  await settings(ctx, [['代码块自动换行', true]])
  assert.equal(await win.locator('.codeScroll').count(), 0)
  await press('Control+z')
  await press('Control+s')
  await until('横向.md', line + '\nshort')
  assert.ok((await read('横向.md')) === raw)
  assert.deepEqual(err, [])
})
test('typed fences apply a default once, undo or backspace only removes the suggested language', async (t) => {
  const ctx = await launch(t, '代码.md', '')
  const { win, press, until, read, err } = ctx
  await settings(ctx, [
    ['默认代码语言', 'python'],
    ['应用默认代码语言', '仅手动输入围栏'],
  ])
  await win.keyboard.type('```')
  await press('Enter')
  await win.locator('.codeLanguage').filter({ hasText: 'python' }).waitFor()
  await press('Backspace')
  await press('Control+s')
  await until('代码.md', '```\n\n```')
  assert.equal(await read('代码.md'), '```\n\n```')
  await press('Control+Enter')
  await win.keyboard.type('~~~')
  await press('Enter')
  await press('Control+z')
  await press('Control+s')
  await until('代码.md', '~~~\n\n~~~')
  await press('Control+Enter')
  await press('Control+Shift+k')
  await press('Control+s')
  await until('代码.md', '~~~\n\n```')
  assert.ok(!(await read('代码.md')).includes('python'))
  assert.deepEqual(err, [])
})
test('last used language follows explicit typed language and picker, menu-only preference leaves raw fences unmodified', async (t) => {
  const ctx = await launch(t, '语言.md', '')
  const { win, press, read, until, err } = ctx
  await settings(ctx, [
    ['默认代码语言', '上次使用'],
    ['应用默认代码语言', '仅菜单和快捷键'],
  ])
  await win.keyboard.type('```js')
  await press('Enter')
  await press('Control+Enter')
  await press('Control+Shift+k')
  await press('Control+s')
  await until('语言.md', '```\n\n```js')
  await win.locator('.codeLanguage').last().click()
  await win.getByLabel('代码块语言', { exact: true }).fill('rust')
  await press('Enter')
  await press('Control+Enter')
  await press('Control+Shift+k')
  await press('Control+Enter')
  await win.keyboard.type('~~~')
  await press('Enter')
  await press('Control+s')
  await until('语言.md', '~~~\n\n~~~')
  assert.equal((await read('语言.md')).match(/```rust/g)?.length, 2)
  assert.deepEqual(err, [])
})
test('Ctrl+wheel zooms only text, release restores normal document scrolling', async (t) => {
  const { win, err } = await launch(
    t,
    '滚动.md',
    '# 文稿\n\n' + '测试段落\n\n'.repeat(800),
  )
  const area = win.locator('.cm-scroller'),
    box = await area.boundingBox()
  await win.mouse.move(box.x + box.width / 2, box.y + 150)
  const size = () =>
    area.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  const original = await size()
  await win.keyboard.down('Control')
  await win.mouse.wheel(0, -100)
  await win.keyboard.up('Control')
  await win.waitForFunction(
    (n) =>
      parseFloat(
        getComputedStyle(document.querySelector('.cm-scroller')).fontSize,
      ) ===
      n + 1,
    original,
    { timeout: 1600 },
  )
  await win.mouse.wheel(0, 240)
  await win.waitForFunction(
    () => document.querySelector('.cm-scroller').scrollTop > 50,
  )
  assert.equal(await size(), original + 1)
  assert.deepEqual(err, [])
})
