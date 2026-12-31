const test = require('node:test'),
  assert = require('node:assert/strict')
const { launch } = require('./launch.cjs')
test('large contents use bounded lists, track edits before a worker refresh, keyboard and folding', async (t) => {
  const heading = '# 原稿\n\n[TOC]\n\n'
  const source =
    heading +
    Array.from({ length: 3000 }, (_, i) => '## 节 ' + i + '\n\n正文\n\n').join(
      '',
    )
  const { win, press, until, read, err } = await launch(t, '目录.md', source)
  await win.waitForSelector('.tocEntry')
  assert.ok((await win.locator('.heading').count()) < 90)
  assert.ok((await win.locator('.tocEntry').count()) < 90)
  await press('End')
  await win.keyboard.insertText('写完了一段很长的文字')
  await win.locator('.tocEntry').nth(3).click()
  await press('End')
  await win.keyboard.insertText('修改')
  await press('Control+s')
  await until('目录.md', '## 节 2修改')
  await win.locator('.heading').first().focus()
  await press('End')
  assert.equal(await win.locator('.heading:focus').innerText(), '节 2999')
  await press('Enter')
  await press('End')
  await win.keyboard.insertText('终')
  await press('Control+s')
  await until('目录.md', '## 节 2999终')
  await win.locator('.heading.current').click({ button: 'right' })
  await win.locator('.fileMenu').getByText('全部折叠').click()
  await win.waitForFunction(
    () => document.querySelectorAll('.heading').length === 1,
  )
  await win.locator('.outlineToggle').first().click()
  await win.locator('.heading').nth(3).waitFor()
  assert.ok(
    await win
      .locator('.cm-content')
      .evaluate((el) => document.activeElement === el),
  )
  await press('Control+Home')
  await win.locator('.toc').evaluate((el) => (el.scrollTop = el.scrollHeight))
  await win.locator('.tocEntry').filter({ hasText: '节 2999终' }).click()
  await press('End')
  await win.keyboard.insertText('篇')
  await press('Control+s')
  await until('目录.md', '节 2999终篇')
  assert.ok((await read('目录.md')).startsWith('# 原稿写完了一段很长的文字'))
  assert.deepEqual(err, [])
})
test('outline section selection includes children, stops at same level and supports undo', async (t) => {
  const source =
    '# 作品\n\n## 摘要\n\n文字\n\n### 子标题\n\n子段落\n\n## 结论\n\n重点'
  const { win, press, read, until, err } = await launch(t, '章节.md', source)
  await win.locator('.heading').nth(1).click({ button: 'right' })
  await win.locator('.fileMenu').getByText('选择整个章节').click()
  await win.keyboard.insertText('新章节\n\n')
  await press('Control+s')
  await until('章节.md', '新章节')
  assert.equal(await read('章节.md'), '# 作品\n\n新章节\n\n## 结论\n\n重点')
  await press('Control+z')
  await press('Control+s')
  await until('章节.md', '子段落')
  assert.equal(await read('章节.md'), source)
  assert.deepEqual(err, [])
})
test('hover footnotes, jump to definition, jump back, fill missing definition and add unused number', async (t) => {
  const source =
    '# 脚注\n\n引文[^2]。还有另一处[^2]。补充[^附]。\n\n~~~\n[^2]: 错误\n~~~\n\n[^2]: 见 **正文**\n    后续内容\n\n最后'
  const { win, press, action, read, until, err } = await launch(
    t,
    '脚注.md',
    source,
  )
  await win.locator('.noteRef').nth(1).hover()
  await win.waitForSelector('.notePreview strong')
  assert.match(await win.locator('.noteBody').innerText(), /正文\n后续内容/)
  await win.getByText('转到脚注').click()
  await press('End')
  await win.keyboard.insertText('修订')
  await press('Control+Home')
  await win.locator('.noteLabel').first().click()
  await win.keyboard.insertText('！')
  await press('Control+s')
  await until('脚注.md', '另一处[^2]！')
  const saved = await read('脚注.md')
  assert.ok(saved.includes('见 **正文**修订'), saved)
  await win.locator('.noteRef').last().hover()
  await win.getByText('补充脚注').click()
  await win.keyboard.insertText('新增内容')
  await press('Control+s')
  await until('脚注.md', '[^附]: 新增内容')
  await press('Control+Home')
  await press('End')
  await action('footnote')
  await win.keyboard.insertText('新增脚注')
  await press('Control+s')
  await until('脚注.md', '[^1]: 新增脚注')
  assert.deepEqual(err, [])
})
test('selection and document stats count Han and words, skip link targets, and switch units', async (t) => {
  const { win, press, action, err } = await launch(
    t,
    '字数.md',
    '# 说明\n\n读 **书** [link](https://example.com/content) Hello世界\n\nEnd',
  )
  const count = win.locator('#counts')
  await win.waitForFunction(
    () => document.querySelector('#counts').textContent === '9 字',
  )
  await press('Control+End')
  await press('Shift+Home')
  assert.equal(await count.innerText(), '1 / 9 字')
  await count.click()
  const row = win.locator('[data-unit=chars]')
  assert.equal(await row.locator('span').last().innerText(), '3')
  await row.click()
  assert.ok((await count.innerText()).startsWith('3 / '))
  assert.ok((await count.innerText()).endsWith('字符'))
  await action('settings')
  await win
    .locator('dialog label')
    .filter({ hasText: '阅读速度' })
    .locator('select')
    .selectOption('200')
  await press('Escape')
  await count.click()
  await win.getByText('按每分钟 200 字', { exact: false }).waitFor()
  await win.locator('[data-unit=words]').click()
  await win.locator('.cm-content').focus()
  await press('Control+a')
  assert.equal(await count.innerText(), '9 / 9 字')
  assert.deepEqual(err, [])
})
test('large selection is measured off the input thread and stale replies cannot overwrite a new selection', async (t) => {
  const { win, press, err } = await launch(
    t,
    '字数.md',
    '中文 English\n\n'.repeat(4000) + 'last',
  )
  await press('Control+a')
  await win.waitForFunction(
    () =>
      document.querySelector('#counts').textContent === '12,001 / 12,001 字',
  )
  await press('Control+End')
  await press('Shift+Home')
  // The count is recomputed off the input thread; wait for the new value.
  await win.waitForFunction(
    () => document.querySelector('#counts').textContent === '1 / 12,001 字',
  )
  assert.equal(await win.locator('#counts').innerText(), '1 / 12,001 字')
  assert.deepEqual(err, [])
})
test('editing a title keeps the inline table of contents at its current scroll position when indexing finishes', async (t) => {
  const source =
    '# 草稿\n\n[TOC]\n\n' +
    Array.from({ length: 400 }, (_, i) => '## 标题 ' + i + '\n\n正文\n\n').join(
      '',
    )
  const { win, press, err } = await launch(t, '索引.md', source)
  await win.waitForSelector('.tocEntry')
  await press('End')
  await win.keyboard.insertText('修订')
  const top = await win.locator('.toc').evaluate((el) => {
    el.scrollTop = el.scrollHeight
    return el.scrollTop
  })
  assert.ok(top > 1000)
  await win
    .locator('#outline .heading')
    .filter({ hasText: '草稿修订' })
    .waitFor()
  const panel = win.locator('.toc')
  assert.equal(await panel.evaluate((el) => el.scrollTop), top)
  await panel.getByText('标题 399', { exact: true }).waitFor()
  assert.deepEqual(err, [])
})
