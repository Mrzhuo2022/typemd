const test = require('node:test'),
  assert = require('node:assert/strict')
const { launch } = require('./launch.cjs')
const fs = require('node:fs/promises'),
  path = require('node:path')
const conversion = require('../app/conversion.cjs')
test('import CSS, apply to editor, style the exported document, switch back', async (t) => {
  const { app, action, win, root, until, saveTo, read, err } = await launch(
    t,
    'draft.md',
    '# 写作\n\n高亮的 **内容**',
  )
  const theme = path.join(root, '胡桃木.css')
  await fs.writeFile(
    theme,
    ':root{--bg-color:#ffefdd} #write h1{color:#943412} #write strong{color:#1133ff} body{display:none} #controls{visibility:hidden} #write p{position:fixed;background-image:url(https://invalid.example/bg.jpg)}',
  )
  await app.evaluate(
    ({ dialog }, file) =>
      (dialog.showOpenDialog = async () => ({ filePaths: [file] })),
    theme,
  )
  await win.locator('nav').getByText('主题').click()
  await win.getByText('导入 CSS 主题…').click()
  await win.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('.h1')).color ===
      'rgb(148, 52, 18)',
  )
  assert.equal(
    await win.locator('.bold').evaluate((el) => getComputedStyle(el).color),
    'rgb(17, 51, 255)',
  )
  await action('settings')
  await win
    .locator('dialog label')
    .filter({ hasText: '导出 HTML' })
    .locator('select')
    .selectOption('true')
  await win.keyboard.press('Escape')
  await saveTo('out.html')
  await action('html')
  await until('out.html', '</html>')
  const html = await read('out.html')
  assert.match(html, /rgb\(148, 52, 18\)/)
  assert.doesNotMatch(html, /invalid\.example|visibility:hidden/)
  await action('light')
  await win.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('.h1')).color !==
      'rgb(148, 52, 18)',
  )
  await win.locator('nav').getByText('主题').click()
  await win.locator('#popup').getByText('胡桃木').click()
  await win.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('.h1')).color ===
      'rgb(148, 52, 18)',
  )
  await saveTo('no-css.html')
  await action('htmlPlain')
  await until('no-css.html', '</html>')
  assert.doesNotMatch(await read('no-css.html'), /<style>/)
  assert.deepEqual(err, [])
})
test(
  'Pandoc menu exports EPUB and imports it as a new Markdown document',
  { skip: !process.env.TYPEMD_PANDOC },
  async (t) => {
    const { win, app, root, saveTo, action, until, err } = await launch(
      t,
      'sample.md',
      '# 山城\n\n早餐 **豆浆**',
    )
    await saveTo('round.epub')
    await action('pandoc')
    await win.waitForFunction(
      () => document.querySelector('dialog select')?.value === 'epub',
    )
    await win.locator('dialog .primary').click()
    await until('round.epub', 'META-INF')
    await app.evaluate(
      ({ dialog }, file) =>
        (dialog.showOpenDialog = async () => ({ filePaths: [file] })),
      path.join(root, 'round.epub'),
    )
    await action('pandoc')
    await win.locator('dialog').getByText('导入其他格式…').click()
    await win.waitForFunction(() =>
      document.querySelector('#title').textContent.includes('round.md'),
    )
    await saveTo('round.md')
    await action('save')
    await until('round.md', '**豆浆**')
    assert.deepEqual(err, [])
  },
)
test(
  'Pandoc format matrix, binary signature and text roundtrips',
  { skip: !process.env.TYPEMD_PANDOC },
  async (t) => {
    const exe = process.env.TYPEMD_PANDOC
    const dir = await fs.mkdtemp(
      path.join(require('node:os').tmpdir(), 'typemd-pandoc-'),
    )
    t.after(() => fs.rm(dir, { recursive: true, force: true }))
    for (const [ext, [, , from]] of Object.entries(conversion.formats)) {
      const { data } = await conversion.produce(
        exe,
        ext,
        '# 书籍\n\n**书稿**\n\n- 甲\n- 乙',
        '书籍',
      )
      if (['odt', 'docx', 'epub', 'pptx'].includes(ext))
        assert.equal(data.subarray(0, 2).toString(), 'PK')
      if (from) {
        const file = path.join(dir, '归档.' + ext)
        await fs.writeFile(file, data)
        const result = await conversion.consume(exe, file)
        assert.match(result.text, /书稿/, ext)
      }
    }
  },
)
test('Pandoc arguments: quotes group words and the output stays ours', () => {
  assert.deepEqual(
    conversion.args(
      '--toc  --reference-doc="C:\\模板 v2.docx" -V title=\'我的 书\'',
    ),
    ['--toc', '--reference-doc=C:\\模板 v2.docx', '-V', 'title=我的 书'],
  )
  assert.deepEqual(conversion.args(''), [])
  assert.deepEqual(conversion.args('  "a b"   \'c d\' e  '), [
    'a b',
    'c d',
    'e',
  ])
  for (const bad of [
    '-o out.html',
    '--output=out.html',
    '--output out.html',
    '"-o"',
    'a\tb',
    'a\nb',
    '"unterminated',
  ])
    assert.throws(() => conversion.args(bad), bad)
  assert.throws(() => conversion.args('x'.repeat(2001)))
})
test(
  'saved Pandoc commands add arguments, run beside the document and come back',
  { skip: !process.env.TYPEMD_PANDOC },
  async (t) => {
    const dir = await fs.mkdtemp(
      path.join(require('node:os').tmpdir(), 'typemd-pandoc-cmd-'),
    )
    t.after(() => fs.rm(dir, { recursive: true, force: true }).catch(() => {}))
    await fs.copyFile('build/icon.png', path.join(dir, 'pic.png'))
    await fs.writeFile(path.join(dir, '笔记.note'), '# 外来\n\n正文 *斜体*\n')
    const { win, app, action, until, saveTo, read, err } = await launch(
      t,
      '命令.md',
      '# 命令\n\n![图](pic.png)\n\n## 甲\n\n正文',
      dir,
    )
    // The output file is ours to manage, whatever the arguments say.
    await saveTo('bad.html')
    await action('pandoc')
    await win.waitForFunction(
      () => document.querySelector('dialog select')?.value === 'epub',
    )
    await win.getByLabel('附加参数').fill('-o bad.html')
    await win.locator('dialog .primary').click()
    await win.getByText(/--output 或 -o/).waitFor()
    assert.equal(await read('bad.html').catch(() => ''), '')
    // Extra arguments run in the document's folder: the picture beside it is
    // embedded and the table of contents appears. The pair is kept by name.
    await win.getByLabel('附加参数').fill('--toc --embed-resources')
    await win.locator('dialog select').first().selectOption('html')
    await win.getByRole('button', { name: '保存为命令' }).click()
    await win.getByLabel('命令名称').fill('带目录的网页')
    await win.keyboard.press('Enter')
    await win.locator('dialog .primary').click()
    await until('bad.html', '</html>')
    const html = await read('bad.html')
    assert.match(html, /<nav id="TOC"/)
    assert.match(html, /src="data:image\/png;base64,/)
    assert.match(html, /命令/)
    // A saved command comes back with its format and arguments, and plain
    // conversions keep the sandbox, which leaves the picture unembedded.
    await action('pandoc')
    await win.waitForFunction(
      () => document.querySelector('dialog select')?.value === 'html',
    )
    assert.equal(
      await win.getByLabel('附加参数').inputValue(),
      '--toc --embed-resources',
    )
    await win
      .getByLabel('自定义命令')
      .selectOption({ label: '带目录的网页 · html' })
    await win.getByLabel('附加参数').fill('')
    await saveTo('plain.html')
    await win.locator('dialog .primary').click()
    await until('plain.html', '</html>')
    const plain = await read('plain.html')
    assert.doesNotMatch(plain, /data:image/)
    assert.match(plain, /src="pic\.png"/)
    // An import command may name its own reader for an unknown extension.
    await app.evaluate(
      ({ dialog }, file) => {
        dialog.showOpenDialog = async () => ({ filePaths: [file] })
      },
      path.join(dir, '笔记.note'),
    )
    await action('pandoc')
    await win.waitForFunction(
      () => document.querySelector('dialog select')?.value === 'html',
    )
    await win.getByLabel('附加参数').fill('--from=markdown')
    await win.locator('dialog').getByText('导入其他格式…').click()
    await win.waitForFunction(() =>
      document.querySelector('#title').textContent.includes('笔记.md'),
    )
    await saveTo('笔记.md')
    await action('save')
    await until('笔记.md', '斜体')
    assert.match(await read('笔记.md'), /正文 \*斜体\*/)
    assert.deepEqual(err, [])
  },
)
