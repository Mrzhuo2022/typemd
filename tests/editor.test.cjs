const { launch } = require('./launch.cjs')
const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs/promises'),
  path = require('node:path')
test('live markdown, checkbox, table, graph, export, source and undo', async (t) => {
  const { win, err, press, action, saveTo, read, until, app } = await launch(t)
  await win.waitForSelector('.tableGrid td')
  await win.waitForSelector('.katex')
  await win.locator('.cm-scroller').evaluate((n) => (n.scrollTop = 750))
  await win.waitForSelector('.diagram svg')
  await press('Control+Home')
  await win.locator('.check input').nth(1).click()
  await win.locator('.tableGrid td').nth(1).click()
  await win.locator('.cellEdit').fill('数据 | 校验')
  await press('Tab')
  assert.equal(await win.locator('.cellEdit').inputValue(), '800')
  await press('Escape')
  await win
    .locator('.tableGrid td')
    .nth(1)
    .click({ modifiers: ['Alt'] })
  await win.locator('dialog .primary').click()
  await saveTo('sample.md')
  await press('Control+s')
  await until('sample.md', '数据 \\| 校验')
  assert.match(await read('sample.md'), /- \[x\] 整理/)
  await press('Control+/')
  await win.waitForSelector('.source')
  await press('Control+z')
  await press('Control+/')
  await win.waitForSelector('.tableGrid')
  assert.match(await win.locator('.tableGrid').innerText(), /清晨/)
  await press('Control+Shift+z')
  await saveTo('sample.html')
  await action('html')
  await until('sample.html', '数据 | 校验')
  const out = await read('sample.html')
  assert.match(out, /<math/)
  assert.match(out, /<svg/)
  await saveTo('print.pdf')
  await action('pdf')
  await until('print.pdf', '%PDF')
  assert.ok((await read('print.pdf')).length > 12000)
  await press('Control+f')
  await win.waitForSelector('.cm-search')
  await press('Escape')
  await press('F8')
  await win.waitForSelector('#editor.focus')
  await press('F9')
  await win.waitForSelector('#editor.typewriter')
  await action('dark')
  await win.waitForSelector('body[data-theme=dark]')
  await app.evaluate(({ dialog }) => {
    globalThis.asks = 0
    dialog.showMessageBox = async () => {
      globalThis.asks++
      return { response: 2 }
    }
  })
  await press('Control+End')
  await win.keyboard.insertText('保留')
  await press('Control+n')
  // "Cancel" leaves everything as it was, so wait for the question itself.
  for (let i = 0; i < 50 && !(await app.evaluate(() => globalThis.asks)); i++)
    await win.waitForTimeout(100)
  assert.match(await win.locator('#title').innerText(), /sample.md/)
  assert.deepEqual(err, [])
})
test('edit during save, crash recovery, keep unsaved changes', async (t) => {
  const dir = await fs.mkdtemp(
    path.join(require('os').tmpdir(), 'typemd-recovery-'),
  )
  const { win, app, press, until, read, err } = await launch(
    t,
    'start.md',
    '初稿',
    dir,
  )
  await app.evaluate(
    ({ dialog }, filePath) => {
      dialog.showSaveDialog = () =>
        new Promise((res) => setTimeout(() => res({ filePath }), 600))
    },
    path.join(dir, 'save.md'),
  )
  await press('Control+End')
  await win.keyboard.insertText('编辑')
  await press('Control+Shift+s')
  await win.waitForTimeout(120)
  await win.keyboard.insertText('尚未保存')
  await until('save.md', '初稿编辑')
  assert.equal(await read('save.md'), '初稿编辑')
  // The recovery file must be on disk before the hard exit below; the
  // backup runs on a timer, so poll for it instead of guessing a delay.
  const drafts = path.join(dir, 'drafts')
  const backedUp = async () => {
    for (const f of await fs.readdir(drafts).catch(() => []))
      if (
        f.endsWith('.json') &&
        (await fs.readFile(path.join(drafts, f), 'utf8')).includes('尚未保存')
      )
        return true
    return false
  }
  for (let i = 0; i < 60 && !(await backedUp()); i++)
    await win.waitForTimeout(100)
  assert.ok(await backedUp(), 'draft written')
  assert.match(await win.locator('#title').textContent(), /●/)
  assert.deepEqual(err, [])
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  await win.waitForTimeout(100).catch(() => {})
  await new Promise((r) => setTimeout(r, 350))
  const reopened = await launch(t, null, null, dir)
  t.after(() =>
    fs
      .rm(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 150 })
      .catch(() => {}),
  )
  await reopened.win.waitForFunction(() =>
    document.querySelector('.cm-content').textContent.includes('尚未保存'),
  )
  await reopened.press('Control+s')
  await reopened.until('save.md', '初稿编辑尚未保存')
  assert.deepEqual(reopened.err, [])
})
test('a damaged recovery file is dropped instead of blanking the window', async (t) => {
  const dir = await fs.mkdtemp(
    path.join(require('os').tmpdir(), 'typemd-recovery-'),
  )
  const drafts = path.join(dir, 'drafts')
  await fs.mkdir(drafts, { recursive: true })
  t.after(() =>
    fs
      .rm(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 150 })
      .catch(() => {}),
  )
  // A truncated write, then a well-formed file with no text in it.
  for (const damaged of ['{"file":"","text":"trunca', '{}']) {
    const file = path.join(drafts, 'lost.json')
    await fs.writeFile(file, damaged)
    const { win, app, err } = await launch(t, null, null, dir)
    assert.doesNotMatch(await win.locator('#title').textContent(), /●/)
    assert.deepEqual(err, [])
    await assert.rejects(fs.stat(file))
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    await win.waitForTimeout(100).catch(() => {})
    await new Promise((r) => setTimeout(r, 350))
  }
})
test('Word roundtrip and folder search', async (t) => {
  const { win, err, press, action, saveTo, until, app, root } = await launch(
    t,
    '起始.md',
    '# 记录\n\n要点 **重点**\n\n- 图书\n- 记录\n\n| 时间 | 进度 |\n|---|---|\n| 今天 | 完成 |',
  )
  await saveTo('roundtrip.docx')
  await action('docx')
  await until('roundtrip.docx', 'word/document.xml')
  await app.evaluate(
    ({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ filePaths: [file] })
    },
    path.join(root, 'roundtrip.docx'),
  )
  await action('import')
  await win.waitForFunction(() =>
    document.querySelector('#title').innerText.includes('roundtrip.md'),
  )
  await saveTo('output.md')
  await press('Control+s')
  await until('output.md', '**重点**')
  await until('output.md', '# 记录')
  await until('output.md', '今天')
  await press('Control+Shift+f')
  await win.locator('dialog input').fill('今天')
  await win.waitForSelector('.results button')
  assert.deepEqual(err, [])
})
test('Chinese IME composition, formatting, external edit conflict, recovery and autosave', async (t) => {
  const { app, win, err, press, action, read, until, root, doc } = await launch(
    t,
    'note.md',
    '# 标题\n\n',
  )
  await press('Control+End')
  const cdp = await win.context().newCDPSession(win)
  await cdp.send('Input.imeSetComposition', {
    text: 'zhongwen',
    selectionStart: 8,
    selectionEnd: 8,
  })
  await cdp.send('Input.insertText', { text: '中文' })
  await press('Shift+Home')
  await press('Control+b')
  await press('Control+End')
  await press('Enter')
  await win.keyboard.type('- [ ] todo')
  await press('Enter')
  await win.keyboard.type('next')
  await press('Control+s')
  await until('note.md', 'next')
  const text = await read('note.md')
  assert.match(text, /\*\*中文\*\*/)
  assert.match(text, /- \[ \] todo\n- \[ \] next/)
  await win.keyboard.insertText('新增')
  await fs.writeFile(doc, '外部编辑')
  await app.evaluate(({ dialog }) => {
    globalThis.asks = 0
    dialog.showMessageBox = async () => {
      globalThis.asks++
      return { response: 2 }
    }
  })
  await press('Control+s')
  // "Cancel" at the conflict prompt leaves the file alone; wait for the
  // prompt itself so the check below follows the decision, not a delay.
  for (let i = 0; i < 50 && !(await app.evaluate(() => globalThis.asks)); i++)
    await win.waitForTimeout(100)
  assert.ok(await app.evaluate(() => globalThis.asks), 'conflict prompt shown')
  assert.equal(await read('note.md'), '外部编辑')
  // The backup of the unsaved text runs on a timer; poll for the file.
  const dir = path.join(root, 'drafts')
  const backup = async () => {
    for (const f of await fs.readdir(dir).catch(() => []))
      if (f.endsWith('.json')) {
        const text = JSON.parse(
          await fs.readFile(path.join(dir, f), 'utf8'),
        ).text
        if (text.endsWith('新增')) return text
      }
    return ''
  }
  for (let i = 0; i < 60 && !(await backup()); i++)
    await win.waitForTimeout(100)
  const drafts = await fs.readdir(dir)
  assert.ok((await backup()).endsWith('新增'))
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1 })
  })
  await press('Control+s')
  await until('note.md', '新增')
  await action('autosave')
  await win.keyboard.insertText('自动保存')
  await until('note.md', '自动保存')
  assert.deepEqual(err, [])
})
