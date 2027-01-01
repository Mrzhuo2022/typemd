const test = require('node:test'),
  assert = require('node:assert/strict')
const { launch } = require('./launch.cjs')
const fs = require('node:fs/promises'),
  path = require('node:path')
const { execute } = require('../app/matcher.cjs')
test('matches account for Unicode offsets, zero-width patterns, group references and literal symbols', () => {
  const run = (source, query, options = {}, replacement = '') =>
    execute({ source, query, options, replacement, operation: 'all' })
  assert.equal(run('İx汉文', '汉', {}, '字').insert, 'İx字文')
  assert.equal(run('😀x', '(?=.)', { regex: true }, '!').insert, '!😀!x')
  assert.equal(run('a.*+[]?b', '.*+[]?', {}, '$0').insert, 'a$0b')
  assert.equal(
    run('x1 x20', 'x(?<n>\\d+)', { regex: true }, '$<n>-$1-$0-$$').insert,
    '1-1-x1-$ 20-20-x20-$',
  )
  assert.equal(
    run(
      'cat Cat Cats cat2',
      'Cat',
      { whole: true, caseSensitive: true },
      'bird',
    ).insert,
    'cat bird Cats cat2',
  )
})
test('live count, navigation, invalid patterns, replacement with capture groups and one-step undo', async (t) => {
  const source = '# 清单\n\nred RED redder red\n\nA-12 A-34'
  const { win, press, read, until, err } = await launch(t, '笔记.md', source)
  const field = win.locator('.findBar [name=search]')
  const count = async (value) =>
    win.waitForFunction(
      (expected) =>
        document.querySelector('.findCount')?.textContent === expected,
      value,
      { timeout: 4000 },
    )
  await press('Control+f')
  await field.fill('red')
  await count('1 / 4')
  await press('Enter')
  await count('2 / 4')
  await press('Shift+Enter')
  await count('1 / 4')
  await win.locator('.findBar .whole').click()
  await count('1 / 3')
  await win.locator('.findBar .caseSensitive').click()
  await count('1 / 2')
  await win.locator('.findBar .regex').click()
  await field.fill('(')
  await count('无效')
  await field.fill('A-(\\d+)')
  await count('1 / 2')
  await press('Control+h')
  await win.locator('[name=replace]').fill('B[$1]')
  await win.locator('.findBar').getByText('全部替换', { exact: true }).click()
  await count('无结果')
  await press('Escape')
  await press('Control+s')
  await until('笔记.md', 'B[12] B[34]')
  await press('Control+z')
  await press('Control+s')
  await until('笔记.md', 'A-12')
  assert.equal(await read('笔记.md'), source)
  assert.deepEqual(err, [])
})
test('single replacement advances past inserted text, including inside a table and undo', async (t) => {
  const { win, press, read, until, err } = await launch(
    t,
    '小节.md',
    '# 标题\n\n苹果\n\n|项目|\n|---|\n|苹果|\n\n结尾',
  )
  await press('Control+h')
  await win.locator('[name=search]').fill('苹果')
  await win.locator('[name=replace]').fill('青苹果')
  await win.locator('.findBar').getByText('替换', { exact: true }).click()
  await win.waitForFunction(
    () => document.querySelector('.findCount')?.textContent === '2 / 2',
  )
  await win.locator('.findBar').getByText('替换', { exact: true }).click()
  await win.waitForFunction(
    () => document.querySelector('.findCount')?.textContent === '1 / 2',
  )
  await press('Escape')
  await press('Control+s')
  await until('小节.md', '|青苹果|')
  assert.equal((await read('小节.md')).split('青苹果').length, 3)
  assert.deepEqual(err, [])
})
test('folder case, regex and whole word options select exact normalized CRLF offsets', async (t) => {
  const { win, press, root, until, read, err } = await launch(
    t,
    '开始.md',
    '起点',
  )
  await fs.writeFile(
    path.join(root, '另页.md'),
    '\ufeffİ 段落\r\ncat-14 cat-333 Cat-55 cats-8\r\n结尾',
  )
  await press('Control+Shift+f')
  const field = win.locator('dialog input')
  await win.locator('.folderFind .regex').click()
  await win.locator('.folderFind .caseSensitive').click()
  await win.locator('.folderFind .whole').click()
  await field.fill('cat-\\d+')
  await win.locator('.results mark').last().waitFor()
  assert.deepEqual(await win.locator('.results mark').allTextContents(), [
    'cat-14',
    'cat-333',
  ])
  await press('ArrowDown')
  await press('Enter')
  await win.waitForFunction(() =>
    document.querySelector('#title').textContent.includes('另页.md'),
  )
  // The match is selected after the file finishes opening.
  await win.waitForFunction(
    () => window.getSelection()?.toString() === 'cat-333',
  )
  await win.keyboard.insertText('已替换')
  await press('Control+s')
  await until('另页.md', '已替换')
  assert.equal(
    await read('另页.md'),
    '\ufeffİ 段落\r\ncat-14 已替换 Cat-55 cats-8\r\n结尾',
  )
  assert.deepEqual(err, [])
})
test('folder search sees unsaved edits in the active file without saving them', async (t) => {
  const { win, press, read, until, err } = await launch(t, '当前.md', '旧内容')
  await press('Control+a')
  await win.keyboard.insertText('编辑中的第一段\n\n完全不同的新内容')
  await press('Control+Shift+f')
  await win.locator('dialog input').fill('新内容')
  await win.locator('.results mark').waitFor()
  assert.equal(await read('当前.md'), '旧内容')
  await press('Enter')
  await win.keyboard.insertText('文本')
  await press('Control+s')
  await until('当前.md', '不同的文本')
  assert.equal(await read('当前.md'), '编辑中的第一段\n\n完全不同的文本')
  assert.deepEqual(err, [])
})
test('folder result from a changed disk file never selects a stale range', async (t) => {
  const { win, press, root, err } = await launch(t, '开始.md', '第一页')
  const target = path.join(root, '已变动.md')
  await fs.writeFile(target, '内容已更改')
  await press('Control+Shift+f')
  await win.locator('dialog input').fill('更改')
  await win.locator('.results mark').waitFor()
  await fs.writeFile(target, '短')
  await press('Enter')
  await win.locator('#notice').filter({ hasText: '请重新搜索' }).waitFor()
  assert.equal(await win.evaluate(() => window.getSelection().toString()), '')
  assert.deepEqual(err, [])
})
test('F3 and Shift+F3 reopen search at the adjacent occurrence', async (t) => {
  const { win, press, err } = await launch(t, '跳转.md', '例子 例子 例子')
  await press('Control+f')
  await win.locator('.findBar [name=search]').fill('例子')
  const wait = async (n) =>
    win.waitForFunction(
      (n) => document.querySelector('.findCount')?.textContent === n + ' / 3',
      n,
      { timeout: 3000 },
    )
  await wait(1)
  await press('Escape')
  await press('F3')
  await wait(2)
  await press('Escape')
  await press('Shift+F3')
  await wait(1)
  assert.deepEqual(err, [])
})
