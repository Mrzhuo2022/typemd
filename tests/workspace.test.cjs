const { launch } = require('./launch.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises'),
  path = require('node:path')
const workspace = require('../app/workspace.cjs')
async function fixture(t) {
  const ctx = await launch(t)
  const base = path.join(ctx.root, '文稿')
  await fs.mkdir(base)
  await fs.writeFile(path.join(base, '第10篇.md'), '# 书页\n\n读书笔记')
  await fs.writeFile(path.join(base, '第2篇.md'), '# 故事\n\n初稿')
  await fs.mkdir(path.join(base, '归档'))
  await ctx.action('open', base)
  await ctx.win.waitForSelector('.entry')
  return { ...ctx, base }
}
test('file tree preserves unsaved edits through rename and move, undo and refresh', async (t) => {
  const { win, press, base, until, err } = await fixture(t)
  const row = (name) => win.locator('.entry').filter({ hasText: name })
  const menu = (label) =>
    win.locator('.fileMenu').getByText(label, { exact: true })
  assert.deepEqual(await win.locator('.entryName').allTextContents(), [
    '归档',
    '第2篇.md',
    '第10篇.md',
  ])
  await row('第2篇.md').click()
  await win.waitForSelector('.h1:text("故事")')
  await press('Control+End')
  await win.keyboard.insertText('，未保存')
  await row('第2篇.md').click({ button: 'right' })
  await menu('重命名…').click()
  await win.locator('dialog input').fill('新的标题.md')
  await win.locator('dialog .primary').click()
  await row('新的标题.md').waitFor()
  await row('新的标题.md').dragTo(row('归档'))
  await win
    .locator('.branch .entry')
    .filter({ hasText: '新的标题.md' })
    .waitFor()
  await press('Control+s')
  await until('文稿/归档/新的标题.md', '初稿，未保存')
  await fs.writeFile(path.join(base, '外部新增.md'), '外部')
  await row('外部新增.md').waitFor()
  await row('第10篇.md').click({ button: 'right' })
  await menu('重命名…').click()
  await win.locator('dialog input').fill('重命名.md')
  await win.locator('dialog .primary').click()
  await row('重命名.md').waitFor()
  await win.locator('#folderbar [data-action=more]').click()
  await menu('撤销移动或重命名').click()
  await row('第10篇.md').waitFor()
  assert.deepEqual(err, [])
})
test('create, duplicate and list documents, relative links and missing file confirmation', async (t) => {
  const { win, press, base, until, err, app, action } = await fixture(t)
  const menu = (label) =>
    win.locator('.fileMenu').getByText(label, { exact: true })
  await win.locator('[data-action=newFolder]').click()
  await win.locator('dialog input').fill('新的文件夹')
  await press('Enter')
  await win.locator('.entry').filter({ hasText: '新的文件夹' }).waitFor()
  await win.locator('[data-action=newFile]').click()
  await win.locator('dialog input').fill('目录')
  await press('Enter')
  await win.waitForFunction(() =>
    document.querySelector('#title').textContent.startsWith('目录.md'),
  )
  await win.keyboard.insertText('目录正文')
  await press('Control+s')
  await until('文稿/目录.md', '目录正文')
  await win
    .locator('.entry')
    .filter({ hasText: '目录.md' })
    .click({ button: 'right' })
  await menu('创建副本…').click()
  await press('Enter')
  await win.locator('.entry').filter({ hasText: '目录 副本.md' }).waitFor()
  assert.equal(
    await fs.readFile(path.join(base, '目录 副本.md'), 'utf8'),
    '目录正文',
  )
  await press('Control+Shift+2')
  await win.locator('.articlePreview').filter({ hasText: '读书笔记' }).waitFor()
  await action('linkTo', '第10篇.md#书页')
  await win.waitForSelector('.h1:text("书页")')
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 0 })
  })
  await action('linkTo', '归档/另一篇.md')
  await win.waitForFunction(() =>
    document.querySelector('#title').textContent.startsWith('另一篇.md'),
  )
  assert.equal(
    await fs.readFile(path.join(base, '归档', '另一篇.md'), 'utf8'),
    '',
  )
  assert.deepEqual(err, [])
})
test('reject path traversal and collisions, do not replace a destination', async (t) => {
  const { base } = await fixture(t)
  await assert.rejects(workspace.create(base, base, '../bad.md', false))
  await assert.rejects(workspace.create(base, base, '第10篇.md', false))
  await assert.rejects(
    workspace.rename(base, path.join(base, '第2篇.md'), base, '第10篇.md'),
  )
  assert.equal(
    await fs.readFile(path.join(base, '第10篇.md'), 'utf8'),
    '# 书页\n\n读书笔记',
  )
  await assert.rejects(
    workspace.rename(
      base,
      path.join(base, '归档'),
      path.join(base, '归档'),
      '子目录',
    ),
  )
})
test('file tree reveals hidden entries on request and keeps skipping node_modules', async (t) => {
  const { win, base, err } = await fixture(t)
  await fs.mkdir(path.join(base, '.notes'))
  await fs.writeFile(path.join(base, '.notes', '草稿.md'), '隐藏')
  await fs.writeFile(path.join(base, '.config.md'), '配置')
  await fs.mkdir(path.join(base, 'node_modules'))
  await fs.writeFile(path.join(base, 'node_modules', '包.md'), '依赖')
  const names = async () =>
    (await win.locator('.entryName').allTextContents()).sort()
  const menu = (label) =>
    win.locator('.fileMenu').getByText(label, { exact: true })
  assert.deepEqual(await names(), ['归档', '第10篇.md', '第2篇.md'])
  await win.locator('#folderbar [data-action=more]').click()
  await menu('显示隐藏文件').click()
  await win.locator('.entryName').filter({ hasText: '.config.md' }).waitFor()
  assert.deepEqual(await names(), [
    '.config.md',
    '.notes',
    '归档',
    '第10篇.md',
    '第2篇.md',
  ])
  // Hidden entries refresh through the watcher as well.
  await fs.writeFile(path.join(base, '.gitignore.md'), '规则')
  await win.locator('.entryName').filter({ hasText: '.gitignore.md' }).waitFor()
  const listed = await workspace.list(base, { hidden: true })
  assert.ok(listed.some((item) => item.name === '.notes'))
  assert.ok(!listed.some((item) => item.name === 'node_modules'))
  await win.locator('#folderbar [data-action=more]').click()
  await menu('显示隐藏文件').click()
  await win
    .locator('.entryName')
    .filter({ hasText: '.config.md' })
    .waitFor({ state: 'hidden' })
  assert.deepEqual(await names(), ['归档', '第10篇.md', '第2篇.md'])
  assert.deepEqual(err, [])
})
test('other files can be listed beside documents and are revealed, never opened, on click', async (t) => {
  const { win, base, app, err } = await fixture(t)
  await fs.copyFile('build/icon.png', path.join(base, '封面.png'))
  await fs.writeFile(path.join(base, '样式.css'), 'body{}')
  const names = async () =>
    (await win.locator('.entryName').allTextContents()).sort()
  const menu = (label) =>
    win.locator('.fileMenu').getByText(label, { exact: true })
  // Documents only, as before, until the reader asks for the rest.
  await win.waitForFunction(
    () => document.querySelectorAll('.entryName').length === 3,
  )
  assert.deepEqual(await names(), ['归档', '第10篇.md', '第2篇.md'])
  await win.locator('#folderbar [data-action=more]').click()
  await menu('显示非 Markdown 文件').click()
  await win.locator('.entryName').filter({ hasText: '封面.png' }).waitFor()
  assert.deepEqual(await names(), [
    '封面.png',
    '归档',
    '样式.css',
    '第10篇.md',
    '第2篇.md',
  ])
  // Clicking such a file shows it in the file manager instead of opening it.
  await app.evaluate(({ shell }) => {
    globalThis.shown = []
    shell.showItemInFolder = (file) => globalThis.shown.push(file)
  })
  await win.locator('.entry').filter({ hasText: '封面.png' }).click()
  // Wait for the main process to be asked, then check it was asked once.
  for (
    let i = 0;
    i < 50 && !(await app.evaluate(() => globalThis.shown.length));
    i++
  )
    await win.waitForTimeout(100)
  await win.waitForTimeout(150)
  assert.deepEqual(await app.evaluate(() => globalThis.shown), [
    path.join(base, '封面.png'),
  ])
  assert.equal(
    (await win.locator('#title').textContent()).includes('未命名'),
    false,
  )
  const listed = await workspace.list(base, { others: true })
  assert.ok(listed.some((item) => item.name === '样式.css'))
  await win.locator('#folderbar [data-action=more]').click()
  await menu('显示非 Markdown 文件').click()
  await win
    .locator('.entryName')
    .filter({ hasText: '样式.css' })
    .waitFor({ state: 'hidden' })
  assert.deepEqual(await names(), ['归档', '第10篇.md', '第2篇.md'])
  assert.deepEqual(err, [])
})
