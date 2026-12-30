const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os')
const JSZip = require('jszip')
const { launch } = require('./launch.cjs')
const test = require('node:test'),
  assert = require('node:assert/strict')
// A scratch folder that already holds the media fixtures when the app starts.
async function withMedia(t, file, content) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-html-'))
  for (const f of ['tiny.webm', 'beep.wav'])
    await fs.copyFile(path.join('tests/fixtures', f), path.join(root, f))
  await fs.copyFile('build/icon.png', path.join(root, 'icon.png'))
  t.after(() => fs.rm(root, { recursive: true, force: true }).catch(() => {}))
  return { root, ...(await launch(t, file, content, root)) }
}
const lines = (win) =>
  win.evaluate(() =>
    Array.from(document.querySelectorAll('.cm-content > *'), (c) =>
      c.textContent.trim(),
    ),
  )
test('raw HTML blocks render sanitized while scripts and styles stay as source', async (t) => {
  const src = [
    '# 页',
    '',
    '<div style="text-align:center;color:#c00" class="hero" onclick="alert(1)"><strong style="position:fixed">粗体</strong> <span data-x="1">文字</span></div>',
    '',
    '<script>alert(1)</script>',
    '',
    '<style>body{display:none}</style>',
    '',
    '<!-- 说明',
    '第二行 -->',
    '',
    '后文',
    '',
  ].join('\n')
  const { win, press, err } = await launch(t, '块.md', src)
  const block = win.locator('.cm-content > .widget.html').first()
  await block.waitFor()
  const html = await block.innerHTML()
  assert.match(html, /<strong>粗体<\/strong>/)
  assert.match(html, /style="color:rgb\(204, 0, 0\);text-align:center"/)
  assert.doesNotMatch(html, /onclick|hero|position|data-x|class=/)
  const text = await win.locator('.cm-content').textContent()
  for (const piece of [
    '<script>alert(1)</script>',
    '<style>body{display:none}</style>',
    '后文',
  ])
    assert.ok(text.includes(piece), piece)
  assert.ok(!text.includes('<!--'))
  const comment = win.locator('.widget.comment')
  assert.equal(await comment.textContent(), '注释')
  // The cursor reveals the source, and leaving hides it again.
  await comment.click()
  await win.waitForFunction(() =>
    document.querySelector('.cm-content').textContent.includes('<!-- 说明'),
  )
  await press('Control+End')
  await comment.waitFor()
  assert.ok(!(await win.locator('.cm-content').textContent()).includes('<!--'))
  assert.deepEqual(err, [])
})
test('details toggles, a lone closer leaves no gap, and clicks on HTML enter the source', async (t) => {
  const src = [
    '<details>',
    '<summary>折叠</summary>',
    '',
    '- 甲',
    '- 乙',
    '',
    '</details>',
    '',
    '尾段',
    '',
    '<p><a href="https://example.com">链接</a></p>',
    '',
  ].join('\n')
  const { win, press, read, until, err } = await launch(t, '折叠.md', src)
  const details = win.locator('.widget.html details')
  await details.waitFor()
  assert.equal(await details.locator('summary').textContent(), '折叠')
  assert.notEqual(await details.getAttribute('open'), null)
  await details.locator('summary').click()
  assert.equal(await details.getAttribute('open'), null)
  await details.locator('summary').click()
  assert.notEqual(await details.getAttribute('open'), null)
  const all = await lines(win)
  assert.ok(!all.some((l) => l.includes('</details>')), all.join('|'))
  // Between the list and the paragraph there is only the blank line from the
  // source; the hidden closer itself takes no height.
  const between = await win.evaluate(() => {
    const kids = Array.from(document.querySelectorAll('.cm-content > *'))
    const at = kids.findIndex((c) => c.textContent.trim() === '尾段')
    return kids
      .slice(at - 2, at)
      .map((c) => Math.round(c.getBoundingClientRect().height))
  })
  assert.equal(between.length, 2)
  assert.ok(between[0] > 0, between.join(','))
  assert.equal(between[1], 0)
  // Clicking anything else in an HTML block moves the caret into its source.
  await win
    .locator('.widget.html')
    .filter({ hasText: '链接' })
    .locator('a')
    .click()
  await win.waitForFunction(() =>
    document
      .querySelector('.cm-content')
      .textContent.includes('<p><a href="https://example.com">链接</a></p>'),
  )
  await press('Control+End')
  await press('Control+s')
  await until('折叠.md', '尾段')
  assert.equal(await read('折叠.md'), src)
  assert.deepEqual(err, [])
})
test('inline tags and entities render, and an unclosed tag stays as source', async (t) => {
  const line =
    '行内 <b>粗</b> <span style="color:red;font-weight:700" class="x">红</span> <font size="4" color="blue">大蓝</font> <u>下</u> <kbd>Ctrl</kbd> <mark>亮</mark> <abbr title="等">简称</abbr> 行尾<br>第二行 &amp; &copy; &#20013;'
  const src = line + '\n\n未闭合 <span style="color:red">标签\n'
  const { win, action, press, err } = await launch(t, '行内.md', src)
  await win.locator('.widget.entity').first().waitFor()
  const marks = await win.evaluate(() =>
    Array.from(
      document.querySelectorAll(
        '.cm-content .bold,.cm-content .htmlInline,.cm-content .under,.cm-content .inlineCode,.cm-content .highlight',
      ),
      (m) =>
        m.className +
        '|' +
        m.textContent +
        '|' +
        (m.getAttribute('style') || '') +
        '|' +
        m.className.split(' ').includes('link'),
    ),
  )
  assert.deepEqual(marks, [
    'bold|粗||false',
    'htmlInline|红|color: red; font-weight: 700;|false',
    'htmlInline|大蓝|color: blue; font-size: 18px;|false',
    'under|下||false',
    'inlineCode|Ctrl||false',
    'highlight|亮||false',
  ])
  assert.deepEqual(
    await win.evaluate(() =>
      Array.from(
        document.querySelectorAll('.widget.entity'),
        (e) => e.textContent,
      ),
    ),
    ['&', '©', '中'],
  )
  const content = win.locator('.cm-content')
  assert.equal(await content.locator('.widget.break').count(), 1)
  const text = await content.textContent()
  assert.ok(
    text.includes('行内 粗 红 大蓝 下 Ctrl 亮 简称 行尾第二行 & © 中'),
    text,
  )
  assert.ok(text.includes('未闭合 <span style="color:red">标签'), text)
  // The caret inside either tag shows that tag as muted source.
  const shown = (a, b) =>
    win.waitForFunction(
      ([a, b]) => {
        const text = document.querySelector('.cm-content').textContent
        return text.includes(a) && !text.includes(b)
      },
      [a, b],
    )
  await action('jump', src.indexOf('<b>'))
  await shown('<b>粗', '</b>')
  assert.equal(await content.locator('.syntax').count(), 1)
  await action('jump', src.indexOf('</b>'))
  await shown('粗</b>', '<b>')
  assert.equal(await content.locator('.syntax').count(), 1)
  // Away from both, the pair is hidden again while another tag takes over.
  const span = '<span style="color:red;font-weight:700"'
  await action('jump', src.indexOf(span))
  await shown(span, '</b>')
  assert.equal(await content.locator('.syntax').count(), 1)
  await press('Control+End')
  await win.waitForFunction(
    (span) => !document.querySelector('.cm-content').textContent.includes(span),
    span,
  )
  assert.deepEqual(err, [])
})
test('local audio and video play from the document folder, remote media stays a placeholder', async (t) => {
  const src = [
    '# 媒体',
    '',
    '<video src="tiny.webm"></video>',
    '',
    '声音 <audio src="beep.wav"></audio> 结束',
    '',
    '<video src="https://example.com/x.mp4"></video>',
    '',
    '<div><picture><source srcset="https://example.com/large.png"><img src="icon.png" width="24"></picture><svg width="10" height="10"><image href="https://example.com/x.png" width="10" height="10"/></svg></div>',
    '',
  ].join('\n')
  const { win, press, read, until, err } = await withMedia(t, '媒体.md', src)
  const video = win.locator('.widget.media video'),
    audio = win.locator('.widget.media audio')
  await win.waitForFunction(() => {
    const v = document.querySelector('.widget.media video'),
      a = document.querySelector('.widget.media audio')
    return v?.readyState >= 2 && a?.readyState >= 1
  })
  assert.equal(await video.evaluate((v) => v.videoWidth), 16)
  for (const m of [video, audio]) {
    assert.match(await m.getAttribute('src'), /^typemd:\/\/media\//)
    assert.notEqual(await m.getAttribute('controls'), null)
    assert.equal(await m.getAttribute('preload'), 'metadata')
  }
  await win
    .locator('.widget.media')
    .filter({ hasText: '[网络音视频 · x.mp4]' })
    .waitFor()
  assert.equal(
    await win.evaluate(
      () =>
        document.querySelectorAll(
          '.widget.media video[src], .widget.media audio[src]',
        ).length,
    ),
    2,
  )
  // Attributes that fetch on their own are dropped; the local picture still
  // resolves and nothing remote is requested (no policy violation below).
  const block = win
    .locator('.widget.html')
    .filter({ has: win.locator('picture') })
  await block.locator('img').waitFor()
  assert.match(
    await block.locator('img').getAttribute('src'),
    /^typemd:\/\/media\//,
  )
  assert.equal(await block.locator('[srcset]').count(), 0)
  assert.equal(await block.locator('svg image').getAttribute('href'), null)
  await press('Control+End')
  await press('Control+s')
  await until('媒体.md', '结束')
  assert.equal(await read('媒体.md'), src)
  assert.deepEqual(err, [])
})
test('exports keep HTML but drop scripts, comments and layout CSS; Word lays out containers', async (t) => {
  const src = [
    '<div style="text-align:center;color:#c00" onclick="alert(1)"><strong style="position:fixed">粗体</strong></div>',
    '',
    '<script>alert(1)</script>',
    '',
    '<!-- 作者备注 -->',
    '',
    '<details>',
    '<summary>折叠</summary>',
    '',
    '- 甲',
    '',
    '</details>',
    '',
    '行内 <b>粗</b> <span style="color:red">红</span> <u>下</u>',
    '',
    '`<u>code</u>`',
    '',
    '<img src="icon.png" width="30">',
    '',
    '<picture><source srcset="https://example.com/large.png"><img src="icon.png" width="20"></picture>',
    '',
    '<video src="tiny.webm"></video>',
    '',
  ].join('\n')
  const { win, action, press, saveTo, until, read, err, root } =
    await withMedia(t, '导出.md', src)
  await press('Control+End')
  await saveTo('out.html')
  await action('html')
  await until('out.html', '</html>')
  const html = await read('out.html')
  for (const piece of [
    '<details>',
    '<summary>折叠</summary>',
    '<b>粗</b>',
    '<span style="color:red">红</span>',
    '<u>下</u>',
    '&lt;u&gt;code&lt;/u&gt;',
    '<video src="tiny.webm"',
    '<img src="data:image/png;base64,',
  ])
    assert.ok(html.includes(piece), piece)
  assert.ok(html.indexOf('<details>') < html.indexOf('<li>甲</li>'))
  assert.match(html, /<img src="data:image\/png;base64,[^"]+" width="30">/)
  assert.match(
    html,
    /<picture><source><img src="data:image\/png;base64,[^"]+"[^>]*style="width:20px"/,
  )
  assert.doesNotMatch(html, /srcset|large\.png/)
  assert.doesNotMatch(
    html,
    /onclick|alert\(1\)|position:\s*fixed|<!--|body\{display/,
  )
  // Word has no details or inline CSS: containers are laid out as their
  // children, and the styles that have an equivalent carry over.
  await saveTo('out.docx')
  await action('docx')
  await until('out.docx', 'word/')
  const zip = await JSZip.loadAsync(
    await fs.readFile(path.join(root, 'out.docx')),
  )
  const body = await zip.file('word/document.xml').async('string')
  for (const piece of ['粗体', '折叠', '甲', '红', '下', '[视频 · tiny.webm]'])
    assert.ok(body.includes(piece), piece)
  assert.match(body, /<w:color w:val="FF0000"/)
  assert.match(body, /<w:color w:val="CC0000"/)
  assert.doesNotMatch(body, /alert\(1\)|作者备注/)
  assert.deepEqual(err, [])
})
test('remote embeds load only after the reader allows them, and new windows follow', async (t) => {
  const src = [
    '# 远程',
    '',
    '<iframe src="https://127.0.0.1:1/embed" width="320" height="180"></iframe>',
    '',
    '<video src="https://127.0.0.1:1/x.mp4"></video>',
    '',
    '<iframe src="http://127.0.0.1:1/plain"></iframe>',
    '',
  ].join('\n')
  const { win, app, action, press, until, read, err, root } = await launch(
    t,
    '远程.md',
    src,
  )
  const policy = () =>
    win.evaluate(() =>
      fetch('typemd://editor/index.html').then((r) =>
        r.headers.get('content-security-policy'),
      ),
    )
  // Off: the page policy forbids frames and remote media, and the tags show
  // as source or a placeholder without any request.
  assert.match(await policy(), /frame-src 'none'/)
  assert.equal(
    await win.locator('.cm-content iframe, .cm-content video').count(),
    0,
  )
  assert.ok(
    (await win.locator('.cm-content').textContent()).includes(
      '<iframe src="https://127.0.0.1:1/embed"',
    ),
  )
  await win
    .locator('.widget.media', { hasText: '[网络音视频 · x.mp4]' })
    .waitFor()
  // Allowing them is persisted for the main process, which shapes the policy.
  await action('settings')
  await win.getByLabel('加载远程嵌入内容', { exact: true }).selectOption('true')
  await press('Escape')
  await until('remote-embeds.txt', '允许')
  assert.match(await policy(), /frame-src https:.*media-src [^;]*https:/)
  // This window keeps the policy it loaded with; a new one picks it up.
  assert.equal(await win.locator('.cm-content iframe').count(), 0)
  const next = app.waitForEvent('window')
  await action('window')
  const second = await next
  await second.waitForSelector('.cm-content')
  const open = (file) =>
    second.evaluate(
      (file) =>
        window.dispatchEvent(
          new CustomEvent('action', { detail: { name: 'open', data: file } }),
        ),
      file,
    )
  await open(path.join(root, '远程.md'))
  const frame = second.locator('.cm-content iframe')
  await frame.waitFor()
  // Only secure addresses qualify, and every frame runs in a sandbox.
  assert.equal(await frame.count(), 1)
  assert.equal(await frame.getAttribute('src'), 'https://127.0.0.1:1/embed')
  assert.equal(
    await frame.getAttribute('sandbox'),
    'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation',
  )
  assert.equal(await frame.getAttribute('referrerpolicy'), 'no-referrer')
  assert.equal(await frame.getAttribute('width'), '320')
  assert.equal(await second.locator('.cm-content video[src]').count(), 1)
  // Exports carry the embeds once they are allowed.
  await app.evaluate(
    ({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ filePath: file })
    },
    path.join(root, 'embeds.html'),
  )
  await second.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent('action', { detail: { name: 'html' } }),
    ),
  )
  await until('embeds.html', '</html>')
  const html = await read('embeds.html')
  assert.match(
    html,
    /<iframe src="https:\/\/127\.0\.0\.1:1\/embed"[^>]*sandbox="/,
  )
  assert.ok(!html.includes('plain'), html.slice(-600))
  assert.deepEqual(err, [])
})
