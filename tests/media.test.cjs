const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises'),
  path = require('node:path')
const { launch } = require('./launch.cjs')
test('reference links, bare URLs, nested emphasis, edit target and undo', async (t) => {
  const source =
    '# 索引\n\n[链接][a] [A][] [A] [**文字**](<a b.md> "说明") www.example.com <abc@example.com>\n\n~~~\n[a]: ignore.md\n~~~\n\n[A]: other.md "原有提示"\n\n## 第 二 节'
  const { win, press, until, err, read } = await launch(t, '文稿.md', source)
  await win.waitForSelector('[data-href="other.md"]')
  assert.equal(await win.locator('[data-href="other.md"]').count(), 3)
  assert.equal(
    await win.locator('[data-href="a b.md"]').getAttribute('title'),
    '说明',
  )
  assert.equal(await win.locator('.link .bold').innerText(), '文字')
  assert.equal(
    await win.locator('[data-href="mailto:abc@example.com"]').innerText(),
    'abc@example.com',
  )
  assert.equal(
    await win.locator('[data-href="https://www.example.com"]').innerText(),
    'www.example.com',
  )
  await win.locator('[data-href="other.md"]').first().click({ button: 'right' })
  await win
    .locator('select[aria-label="链接到本文标题"]')
    .selectOption('#第-二-节')
  await win.locator('input[aria-label="显示文字"]').fill('文章')
  await win.locator('dialog .primary').click()
  await press('Control+s')
  await until('文稿.md', '[文章](#第-二-节 "原有提示")')
  await press('Control+z')
  await press('Control+s')
  await until('文稿.md', '[链接][a]')
  assert.equal(await read('文稿.md'), source)
  assert.deepEqual(err, [])
})
test('image right click, proportional zoom, rendered HTML export and undo', async (t) => {
  const source = '# 图片\n\n![示例](art.png "说明")\n\n结束'
  const { root, win, press, until, err, action, saveTo, read } = await launch(
    t,
    '文稿.md',
    source,
  )
  await fs.copyFile('build/icon.png', path.join(root, 'art.png'))
  await action('source')
  await action('source')
  await win.locator('.image img').click({ button: 'right' })
  await win.getByText('50%', { exact: true }).click()
  await win.locator('[aria-label="替代文字"]').fill('图 & "说明"')
  await win.locator('dialog .primary').click()
  await press('Control+s')
  await until('文稿.md', 'zoom:50%')
  await press('Control+Home')
  const img = win.locator('.image img')
  await img.waitFor()
  assert.equal(await img.getAttribute('alt'), '图 & "说明"')
  // Subpixel layout may round the rendered width a little.
  const ratio = await img.evaluate(
    (n) => n.getBoundingClientRect().width / n.naturalWidth,
  )
  assert.ok(Math.abs(ratio - 0.5) < 0.02, String(ratio))
  await saveTo('out.html')
  await action('html')
  await until('out.html', '</html>')
  const out = await read('out.html')
  assert.match(out, /src="data:image\/png;base64/)
  assert.match(out, /zoom:\s*50%/)
  await press('Control+z')
  await press('Control+s')
  await until('文稿.md', '![示例]')
  assert.equal(await read('文稿.md'), source)
  assert.deepEqual(err, [])
})
test('HTML image size and title can be read without copying unsafe attributes to export', async (t) => {
  const { root, win, action, read, until, saveTo, err } = await launch(
    t,
    '图片.md',
    '# 本地\n\n<img src="img.png" alt="图" width="170" style="position:fixed" onerror="alert(1)" />\n\n`<u>code</u>`',
  )
  await fs.copyFile('build/icon.png', path.join(root, 'img.png'))
  await action('source')
  await action('source')
  const img = win.locator('.image img')
  await img.waitFor()
  assert.equal(await img.evaluate((n) => n.width), 170)
  await saveTo('out.html')
  await action('html')
  await until('out.html', '</html>')
  const html = await read('out.html')
  assert.doesNotMatch(html, /onerror|position:fixed|alert\(1\)/)
  assert.match(html, /&lt;u&gt;code&lt;\/u&gt;/)
  assert.deepEqual(err, [])
})
test('multiple local image picker, reference reuse and resized HTML paths update together', async (t) => {
  const source =
    '# 画册\n\n<img alt="src=other.png" src="art.png" width="80" />\n\n![大图][photo]\n\n![小图][photo]\n\n[photo]: art.png "图"\n\n末尾'
  const { app, win, press, action, read, until, err, root } = await launch(
    t,
    '集.md',
    source,
  )
  const files = ['art.png', '图 2.png'].map((f) => path.join(root, f))
  for (const item of files) await fs.copyFile('build/icon.png', item)
  await app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async (opts) => ({ filePaths: files })
  }, files)
  await press('Control+End')
  await action('chooseImage')
  await win.waitForFunction(() =>
    document.querySelector('#title').textContent.includes('●'),
  )
  await press('Control+s')
  await until('集.md', '![图 2.png](%E5%9B%BE%202.png)')
  assert.ok(
    (await read('集.md')).includes('![art.png](art.png)\n\n![图 2.png]'),
  )
  await press('Control+z')
  await action('manageImages')
  assert.equal(await win.locator('.assetRow').count(), 1)
  await win.locator('.assetRow input').check()
  await win.getByText('复制到图片目录').click()
  await win.waitForSelector('dialog', { state: 'hidden' })
  await press('Control+s')
  await until('集.md', '%E9%9B%86.assets')
  const actual = await read('集.md')
  assert.equal(actual, source.replaceAll('art.png', '%E9%9B%86.assets/art.png'))
  assert.deepEqual(err, [])
})
test('local pictures share a scoped preview while mounted, and get a new URL after teardown', async (t) => {
  const { root, win, action, err } = await launch(t, '图片.md', '# 图片')
  await fs.copyFile('build/icon.png', path.join(root, 'art.png'))
  const note = path.join(root, '共享.md')
  await fs.writeFile(note, '# 同一张图片\n\n![一](art.png)\n\n![二](art.png)')
  await action('open', note)
  const urls = async () => {
    await win.waitForFunction(
      () => document.querySelectorAll('.image img').length === 2,
    )
    return win
      .locator('.image img')
      .evaluateAll((images) => images.map((img) => img.src))
  }
  const [a, b] = await urls()
  assert.equal(a, b)
  assert.ok(a.startsWith('typemd://media/'))
  await win.locator('.image img').first().click({ button: 'right' })
  await win.waitForFunction(
    (a) => document.querySelector('.imagePreview img')?.src === a,
    a,
  )
  await win.keyboard.press('Escape')
  await action('source')
  await win.waitForSelector('.cm-lineNumbers')
  await action('source')
  assert.notEqual((await urls())[0], a)
  assert.deepEqual(err, [])
})
