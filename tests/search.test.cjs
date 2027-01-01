const test = require('node:test'),
  assert = require('node:assert/strict')
const { launch } = require('./launch.cjs')
const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os')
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

test('folder search paginates beyond 200 hits without duplicates or gaps', async (t) => {
  const { search } = require('../app/library.cjs')
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-page-unit-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  for (let f = 0; f < 4; f++) {
    const lines = Array.from(
      { length: 120 },
      (_, i) => `第${i}行 针脚 ${f}-${i}`,
    )
    await fs.writeFile(path.join(dir, `f${f}.md`), lines.join('\n'))
  }
  const all = []
  let cursor = null
  for (let guard = 0; guard < 10; guard++) {
    const page = await search(dir, '针脚', new AbortController().signal, {
      cursor,
    })
    all.push(...page.hits)
    cursor = page.nextCursor || null
    if (!page.more || !cursor || !page.hits.length) break
  }
  assert.equal(all.length, 480)
  assert.equal(new Set(all.map((h) => h.file + ':' + h.pos)).size, 480)
  // Custom page size returns everything in one call.
  const big = await search(dir, '针脚', new AbortController().signal, {
    limit: 600,
  })
  assert.equal(big.hits.length, 480)
  assert.equal(big.more, undefined)
})

test('folder search dialog loads more results past the first page', async (t) => {
  const { win, press, root, err } = await launch(t, '入口.md', '无匹配内容')
  await fs.mkdir(path.join(root, '子目录'))
  for (let i = 0; i < 230; i++) {
    const dir = i < 50 ? path.join(root, '子目录') : root
    await fs.writeFile(
      path.join(dir, `页${String(i).padStart(3, '0')}.md`),
      `# 标题 ${i}\n\n第 ${i} 段含有目标关键词。\n`,
    )
  }
  await press('Control+Shift+f')
  await win.locator('dialog input').fill('目标关键词')
  await win.waitForFunction(
    () => document.querySelectorAll('.results button').length === 200,
  )
  const more = win.locator('.moreResults')
  await more.waitFor({ state: 'visible' })
  await win.locator('dialog input').focus()
  await press('ArrowDown')
  assert.equal(await win.locator('.moreResults').textContent(), '加载更多结果')
  await more.click()
  await win.waitForFunction(
    () => document.querySelectorAll('.results button').length === 230,
  )
  await win.waitForFunction(() => {
    const b = document.querySelector('.moreResults')
    return b && b.hidden
  })
  assert.match(await win.locator('dialog .empty').textContent(), /^230 处匹配/)
  assert.deepEqual(err, [])
})

test('a page cut by the time budget resumes after the last finished file', async (t) => {
  const { search } = require('../app/library.cjs')
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-partial-unit-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  // Every tenth file holds a hit; the rest are read for nothing.
  const names = Array.from(
    { length: 60 },
    (_, i) => 'f' + String(i).padStart(2, '0'),
  )
  const hit = (name) => name.endsWith('0')
  for (const name of names)
    await fs.writeFile(
      path.join(dir, name + '.md'),
      hit(name) ? '针脚 here\nmore text' : 'nothing\nto see',
    )
  const signal = new AbortController().signal
  const expected = names.filter(hit)
  // The budget is checked every 32 entries; a clock that jumps makes the
  // first check expire it.
  const realNow = Date.now
  let now = realNow()
  Date.now = () => (now += 1000)
  t.after(() => (Date.now = realNow))
  const first = await search(dir, '针脚', signal, { budgetMs: 500 })
  Date.now = realNow
  assert.equal(first.partial, true)
  assert.equal(first.more, true)
  assert.ok(first.hits.length && first.hits.length < expected.length)
  // The cursor names a file that was read to the end, hit or not, and asks
  // to skip it whole.
  const cursor = first.nextCursor
  assert.equal(cursor.pos, -1)
  assert.ok(names.includes(path.basename(cursor.file, '.md')))
  const seen = first.hits.map((h) => path.basename(h.file))
  const rest = await search(dir, '针脚', signal, { cursor })
  assert.equal(rest.partial, undefined)
  seen.push(...rest.hits.map((h) => path.basename(h.file)))
  assert.deepEqual(seen.sort(), expected.map((n) => n + '.md').sort())
  // A cursor file is not read again, whatever it holds.
  const skip = await search(dir, '针脚', signal, {
    cursor: { file: path.join(dir, 'f00.md'), pos: -1 },
  })
  assert.ok(!skip.hits.some((h) => h.file.endsWith('f00.md')))
})
