const fs = require('node:fs/promises'),
  path = require('node:path')
const { launch } = require('./launch.cjs')
const test = require('node:test'),
  assert = require('node:assert/strict')
test('clicking a rendered image opens a viewer, modified clicks edit the source', async (t) => {
  const src = '# 图\n\n![图标](icon.png)\n\n后文'
  const { win, root, action, press, until, read, err } = await launch(t)
  await fs.copyFile('build/icon.png', path.join(root, 'icon.png'))
  await fs.writeFile(path.join(root, '查看.md'), src)
  await action('open', path.join(root, '查看.md'))
  const picture = win.locator('.cm-content .image img')
  await picture.waitFor()
  await picture.click()
  const viewer = win.locator('dialog .lightbox')
  await viewer.waitFor()
  assert.match(await win.locator('.dialogTitle').textContent(), /图片 · 图标/)
  assert.match(await win.locator('.lightboxHint').textContent(), /\d+ × \d+/)
  // Viewing leaves the Markdown in place.
  assert.equal(await picture.count(), 1)
  const stage = win.locator('.lightboxStage')
  await win.locator('.lightbox img').click()
  assert.ok((await stage.getAttribute('class')).includes('actual'))
  await viewer.getByRole('button', { name: '适应窗口' }).click()
  assert.ok(!(await stage.getAttribute('class')).includes('actual'))
  await press('Escape')
  await win.locator('dialog').waitFor({ state: 'hidden' })
  assert.ok(
    await win.evaluate(() =>
      document.querySelector('.cm-content').matches(':focus'),
    ),
  )
  // ⌃-click is a right click on macOS, so the modified click uses ⌘ there.
  await picture.click({
    modifiers: process.platform === 'darwin' ? ['Meta'] : ['Control'],
  })
  await picture.waitFor({ state: 'hidden' })
  assert.ok(
    (await win.locator('.cm-content').textContent()).includes('![图标]'),
  )
  await press('Control+s')
  await until('查看.md', '后文')
  assert.equal(await read('查看.md'), src)
  assert.deepEqual(err, [])
})
test('an image that cannot load opens its source instead of a viewer', async (t) => {
  const { win, press, err } = await launch(
    t,
    '缺失.md',
    '![丢失](missing.png)\n\n后文',
  )
  const image = win.locator('.cm-content .image')
  await image.filter({ hasText: '无法读取图片' }).waitFor()
  await image.click()
  assert.equal(await win.locator('dialog .lightbox').count(), 0)
  assert.ok(
    (await win.locator('.cm-content').textContent()).includes('![丢失]'),
  )
  assert.deepEqual(err, [])
})
