const { launch } = require('./launch.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises'),
  path = require('node:path')
async function configure(env, prefs) {
  await env.action('settings')
  for (const [label, value] of Object.entries(prefs)) {
    await env.win
      .getByLabel(label, { exact: true })
      .selectOption(JSON.stringify(value))
  }
  await env.press('Escape')
  await env.win.locator('.cm-content').focus()
}
test('paragraph focus includes soft breaks and selections while excluding surrounding paragraphs', async (t) => {
  const { win, action, press, err } = await launch(
    t,
    '软换行.md',
    '# 开头\n\n第一行\n第二行\n第三行\n\n结尾',
  )
  await action('focus')
  await action('jump', 7)
  const lines = win.locator('.cm-line.focused')
  // The focus decoration lands a frame or two after the caret moves.
  const focused = async (count) => {
    await win.waitForFunction(
      (n) => document.querySelectorAll('.cm-line.focused').length === n,
      count,
    )
    return lines
  }
  assert.deepEqual(await (await focused(3)).allTextContents(), [
    '第一行',
    '第二行',
    '第三行',
  ])
  await press('Control+End')
  assert.deepEqual(await (await focused(1)).allTextContents(), ['结尾'])
  await press('Control+a')
  await focused(7)
  assert.equal(await lines.count(), 7)
  await action('focus')
  assert.equal(await lines.count(), 0)
  assert.deepEqual(err, [])
})
test('typewriter mode centers typing and respects manual navigation preference', async (t) => {
  const note = Array.from({ length: 80 }, (_, i) => '第 ' + i + ' 段').join(
    '\n\n',
  )
  const env = await launch(t, '居中.md', note)
  const { win, action, press, err } = env
  const distance = () =>
    win.evaluate(() => {
      const sel = window.getSelection()
      const r = sel.getRangeAt(0).getBoundingClientRect(),
        sc = document.querySelector('.cm-scroller').getBoundingClientRect()
      return Math.round(Math.abs((r.top + r.bottom - sc.top - sc.bottom) / 2))
    })
  // Centering follows the caret a frame or more later on a slow machine, so
  // the three "it centered" checks wait for the position instead of a delay.
  // The scroll that must NOT happen is still checked after a short pause.
  const centered = async (label) => {
    const end = Date.now() + 4000
    let d = await distance()
    while (d >= 8 && Date.now() < end) {
      await win.waitForTimeout(50)
      d = await distance()
    }
    assert.ok(d < 8, label + ' ' + d)
  }
  await action('typewriter')
  await action('jump', note.indexOf('第 38 段') + 2)
  await centered('center at jump')
  await configure(env, { 打字机模式始终居中光标: false })
  const y = () => win.locator('.cm-scroller').evaluate((el) => el.scrollTop)
  const old = await y()
  await press('ArrowDown')
  await press('ArrowDown')
  await win.waitForTimeout(180)
  assert.ok(Math.abs((await y()) - old) < 2)
  await win.keyboard.insertText('续写')
  await centered('center after typing')
  await press('Control+End')
  await win.keyboard.insertText('最后一段')
  await centered('center at end')
  assert.deepEqual(err, [])
})
test('smart display preserves raw Markdown, ignores code and applies to HTML', async (t) => {
  const text =
    '# 手记\n\n"Hello" -- it\'s fine... --- 好\n\n`"text" --`\n\n```js\n"code" --\n```\n\n正文'
  const env = await launch(t, '原文.md', text)
  const { win, err, saveTo, action, until, read, press } = env
  await configure(env, { 智能引号: '仅排版', 智能破折号和省略号: '仅排版' })
  assert.ok(
    (await win.locator('.cm-content').textContent()).includes(
      '“Hello” – it’s fine… — 好',
    ),
  )
  assert.equal(await win.locator('.smartGlyph').count(), 6)
  await action('source')
  assert.equal(await win.locator('.smartGlyph').count(), 0)
  await press('Control+End')
  await win.keyboard.insertText('!')
  await press('Control+s')
  await until('原文.md', '正文!')
  assert.equal(await read('原文.md'), text + '!')
  await saveTo('page.html')
  await action('html')
  await until('page.html', '</html>')
  const html = await read('page.html')
  assert.match(html, /“Hello” – it’s fine… — 好/)
  assert.ok(
    html.includes('<code>&quot;text&quot; --</code>') ||
      html.includes('<code>"text" --</code>'),
  )
  assert.deepEqual(err, [])
})
test('smart input, undo to literal punctuation and protect source, code, lists and rules', async (t) => {
  const env = await launch(t, '引号.md', '记录 ')
  const { win, press, read, until, err } = env
  await configure(env, {
    智能引号: '输入时转换',
    智能破折号和省略号: '输入时转换',
    双引号样式: '「」',
  })
  await press('Control+End')
  await win.keyboard.type('"Hello" -- ok... ocean---land...')
  await press('Control+z')
  await press('Control+s')
  await until('引号.md', 'land...')
  assert.equal(await read('引号.md'), '记录 「Hello」 – ok… ocean—land...')
  await press('Control+Shift+z')
  await press('Enter')
  await win.keyboard.type('---')
  await press('Enter')
  await win.keyboard.type('```js')
  await press('Enter')
  await win.keyboard.type('x--')
  await press('Control+/')
  await press('Control+End')
  await press('Enter')
  await win.keyboard.type("I'm -- ok...")
  await press('Control+s')
  await until('引号.md', 'ok...')
  const md = await read('引号.md')
  assert.equal(
    md,
    "记录 「Hello」 – ok… ocean—land…\n\n---\n\n```js\nx--\n```\nI'm -- ok...",
  )
  assert.deepEqual(err, [])
})
test('seamless menu and anchored word count, dismiss outside and restore editor', async (t) => {
  const { action, win, press, err } = await launch(t, '沉浸.md', '文字')
  await action('seamless')
  assert.ok(await win.locator('nav').isHidden())
  await win.getByLabel('主菜单', { exact: true }).click()
  assert.ok(await win.locator('#popup').isVisible())
  await press('Escape')
  await win.locator('#counts').click()
  const box = await win.locator('dialog').boundingBox()
  const viewport = await win.evaluate(() => [innerWidth, innerHeight])
  assert.ok(
    viewport[0] - box.x - box.width < 20 &&
      viewport[1] - box.y - box.height < 50,
  )
  await win.mouse.click(420, 230)
  await win.locator('dialog').waitFor({ state: 'hidden' })
  await press('F10')
  await win.locator('nav').getByText('视图').click()
  await win.locator('#popup').getByText('无缝窗口').click()
  assert.ok(await win.locator('nav').isVisible())
  assert.deepEqual(err, [])
})
test('large UTF-8 BOM and CRLF file survives binary transfer, editing and worker replacement', async (t) => {
  const source =
    '\ufeff# 开头\r\n\r\n' +
    '一段正文\r\n\r\n'.repeat(46500) +
    '## 最后\r\n\r\n完'
  const env = await launch(t, '初稿.md', '初稿')
  const { win, root, press, action, read, until, err } = env
  await fs.writeFile(path.join(root, '大文档.md'), source)
  await action('open', path.join(root, '大文档.md'))
  await win.locator('.heading').getByText('最后', { exact: true }).waitFor()
  await press('Control+End')
  await win.keyboard.insertText('稿')
  await press('Control+s')
  await until('大文档.md', '完稿')
  assert.ok((await read('大文档.md')) === source + '稿')
  await action('open', path.join(root, '初稿.md'))
  await win.waitForFunction(
    () => document.querySelector('#counts').innerText === '2 字',
  )
  await action('reopen')
  await win.locator('.heading').getByText('最后', { exact: true }).waitFor()
  assert.deepEqual(err, [])
})
test('render mode persists across application restart', async (t) => {
  const dir = await fs.mkdtemp(
    path.join(require('node:os').tmpdir(), 'typemd-pref-'),
  )
  const env = await launch(t, '测试.md', '正文', dir)
  await configure(env, { 渲染模式: '省内存' })
  await env.until('render-mode.txt', '省内存')
  await configure(env, { 渲染模式: '硬件加速' })
  await env.until('render-mode.txt', '硬件加速')
  await env.app.close()
  const again = await launch(t, '另一篇.md', '二', dir)
  await again.action('settings')
  assert.equal(
    await again.win.getByLabel('渲染模式', { exact: true }).inputValue(),
    JSON.stringify('硬件加速'),
  )
  await again.win
    .getByLabel('渲染模式', { exact: true })
    .selectOption(JSON.stringify('省内存'))
  await again.until('render-mode.txt', '省内存')
  await again.app.close()
  await fs.rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 6,
    retryDelay: 200,
  })
})
