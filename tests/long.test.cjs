const { launch } = require('./launch.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')

test('long fenced code retains its Markdown context after a distant jump and edits', async (t) => {
  const head = '第一页\n===\n\n````python\n'
  const half = '# 代码中的注释 **文字**\nprint("hello")\n'.repeat(6000)
  const tail = '\n````\n\n## 最后一章\n\n正文'
  const text = head + half + '# middle\n' + half + tail
  const { win, err, action, press, read, until } = await launch(
    t,
    'long.md',
    text,
  )
  await win.waitForFunction(
    () => document.querySelectorAll('.heading').length === 2,
  )
  await action('jump', head.length + half.length)
  await win.locator('.cm-line.fenced').filter({ hasText: 'middle' }).waitFor()
  assert.equal(await win.locator('.cm-line.h1').count(), 0)
  assert.equal(await win.locator('.cm-line .bold').count(), 0)
  await press('End')
  await win.keyboard.insertText('更新')
  await press('Control+s')
  await until('long.md', 'middle更新')
  assert.equal(await read('long.md'), text.replace('middle', 'middle更新'))
  await press('Control+a')
  await win.keyboard.insertText('print("selected")')
  await press('Control+s')
  await until('long.md', 'selected')
  assert.equal(await read('long.md'), head + 'print("selected")' + tail)
  assert.deepEqual(err, [])
})
test('long document reuses only visible syntax across jumps, edits and undo', async (t) => {
  const section = (i) =>
    '## 小节 ' +
    i +
    '\n\n**文字' +
    i +
    '** 和 [链接](https://example.org/' +
    i +
    ')\n\n'
  let text = Array.from({ length: 7600 }, (_, i) => section(i)).join('')
  const { action, win, press, read, until, err } = await launch(
    t,
    '连续输入.md',
    text,
  )
  for (const i of [6100, 120, 3500, 6099]) {
    const pos = text.indexOf('**文字' + i + '**')
    const bold = win
      .locator('.bold')
      .filter({ hasText: new RegExp('^文字' + i + '$') })
    await action('jump', pos + 3)
    await bold.waitFor()
    await press('End')
    await win.keyboard.type('abc123')
    const target = '[链接](https://example.org/' + i + ')'
    text = text.replace(target, target + 'abc123')
    const href = 'https://example.org/' + (i + 1)
    await win
      .locator('.link[data-href="' + href + '"]')
      .first()
      .waitFor({ state: 'attached' })
    await action('jump', pos + 3)
    await press('Home')
    await win.keyboard.insertText('改变 ')
    await bold.waitFor()
    await press('Control+z')
    await bold.waitFor()
  }
  await press('Control+s')
  await until('连续输入.md', '6099)abc123')
  assert.ok((await read('连续输入.md')) === text)
  assert.deepEqual(err, [])
})
