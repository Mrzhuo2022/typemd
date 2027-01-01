const fs = require('node:fs/promises'),
  path = require('node:path')
const { launch } = require('./launch.cjs')
const test = require('node:test'),
  assert = require('node:assert/strict')

const themeNames = [
  'github-like.css',
  'pixyll-like.css',
  'night-like.css',
  'pie-like.css',
  'vars-hover-like.css',
]

async function applyTheme(env, name) {
  await env.action('theme/' + name)
  await env.win.waitForTimeout(150)
}
async function applyExportTheme(env) {
  await env.action('settings')
  await env.win
    .getByLabel('导出 HTML、PDF 和长图时使用当前主题', { exact: true })
    .selectOption(JSON.stringify(true))
  await env.press('Escape')
}
async function exportHtml(env, name) {
  await env.saveTo(name)
  await env.action('html')
  await env.until(name, '</html>')
  return env.read(name)
}
const headStyleText = (win) =>
  win.evaluate(() =>
    [...document.querySelectorAll('head style')]
      .map((s) => s.textContent)
      .join('\n'),
  )

test('five theme samples apply in editor and export while unsafe CSS is filtered', async (t) => {
  const env = await launch(
    t,
    '主题.md',
    [
      '# 标题一',
      '',
      '## 标题二',
      '',
      '正文 **重点** 和 [链接](https://example.com) 与 `行内代码`。',
      '',
      '> 引用段落',
      '',
      '- 列表项 `列表代码`',
      '',
      '| A | B |',
      '| --- | --- |',
      '| 甲 | 乙 |',
      '',
    ].join('\n'),
  )
  const { win, action, root, err } = env
  const themesDir = path.join(root, 'themes')
  await fs.mkdir(themesDir, { recursive: true })
  for (const name of themeNames)
    await fs.copyFile(
      path.join(__dirname, 'fixtures', 'themes', name),
      path.join(themesDir, name),
    )
  await action('reloadThemes')
  await applyExportTheme(env)

  // 1. Variables, comma-separated headings, var() colors and safe spacing.
  await applyTheme(env, 'github-like.css')
  await win.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('.h1')).borderBottomColor ===
      'rgb(234, 236, 239)',
  )
  const gh = await win.evaluate(() => {
    const h1 = getComputedStyle(document.querySelector('.h1'))
    return {
      marginTop: h1.marginTop,
      paddingBottom: parseFloat(h1.paddingBottom),
      color: h1.color,
      codeBg: getComputedStyle(document.querySelector('.inlineCode'))
        .backgroundColor,
      bodyDisplay: getComputedStyle(document.body).display,
    }
  })
  assert.equal(gh.marginTop, '24px')
  assert.ok(gh.paddingBottom > 0)
  assert.equal(gh.color, 'rgb(36, 41, 46)')
  assert.equal(gh.codeBg, 'rgb(246, 248, 250)')
  assert.notEqual(gh.bodyDisplay, 'none')
  assert.doesNotMatch(await headStyleText(win), /tracker\.example/i)
  assert.notEqual(
    await win
      .locator('.cm-content')
      .evaluate((el) => getComputedStyle(el).position),
    'fixed',
  )
  const ghHtml = await exportHtml(env, 'gh.html')
  assert.match(
    ghHtml,
    /article (?:table )?tr:nth-child\((?:even|2n)\) td\{background-color:rgb\(246, 248, 250\)\}/,
  )
  assert.doesNotMatch(ghHtml, /tracker\.example/)

  // 2. Quote border/padding, descendant li code chain and export blockquote p.
  await applyTheme(env, 'pixyll-like.css')
  await win.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('.quote')).borderLeftWidth ===
      '4px',
  )
  assert.equal(
    await win
      .locator('.quote')
      .evaluate((el) => getComputedStyle(el).paddingLeft),
    '16px',
  )
  assert.equal(
    await win
      .locator('.list .inlineCode')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgb(238, 238, 238)',
  )
  const pxHtml = await exportHtml(env, 'px.html')
  assert.match(pxHtml, /article blockquote p\{[^}]*color:rgb\(102, 102, 102\)/)

  // 3. var() chains on body/html colors and strong accent.
  await applyTheme(env, 'night-like.css')
  await win.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('.bold')).color ===
      'rgb(137, 180, 250)',
  )
  assert.equal(
    await win.evaluate(
      () => getComputedStyle(document.querySelector('.cm-content')).color,
    ),
    'rgb(205, 214, 244)',
  )

  // 4. Non-standard custom properties, margin-top and li::marker on export.
  await applyTheme(env, 'pie-like.css')
  await win.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('.h2')).color ===
      'rgb(192, 72, 81)',
  )
  const h2Margin = await win
    .locator('.h2')
    .evaluate((el) => parseFloat(getComputedStyle(el).marginTop))
  assert.ok(h2Margin > 10)
  const pieHtml = await exportHtml(env, 'pie.html')
  assert.match(pieHtml, /li::marker\{color:rgb\(192, 72, 81\)\}/)
  assert.doesNotMatch(pieHtml, /FAKE|content:/)

  // 5. Custom variable in hover border, ::selection and rejected imports/urls,
  //    functions outside the allow-list and properties that would hide text.
  await applyTheme(env, 'vars-hover-like.css')
  const hoverCss = await headStyleText(win)
  assert.ok(hoverCss.includes('.link:hover'))
  assert.ok(hoverCss.includes('var(--my-accent)'))
  assert.ok(hoverCss.includes('::selection'))
  assert.doesNotMatch(
    hoverCss,
    /evil\.example|@import|image-set|element\(|--leak:/,
  )
  assert.doesNotMatch(hoverCss, /\.cm-content\{[^}]*opacity/)
  const hoverHtml = await exportHtml(env, 'hover.html')
  assert.match(hoverHtml, /article a:hover\{/)
  assert.doesNotMatch(
    hoverHtml,
    /evil\.example|@import|image-set|element\(|--leak:/,
  )

  assert.deepEqual(err, [])
})

test('child combinator > is preserved verbatim in exported CSS', async (t) => {
  const env = await launch(t, '子代.md', '# 标题\n\n- 列表项\n')
  const { win, action, root } = env
  const themesDir = path.join(root, 'themes')
  await fs.mkdir(themesDir, { recursive: true })
  await fs.writeFile(
    path.join(themesDir, 'child.css'),
    '#write ul > li { color: #123456; } #write > h1 { margin-top: 10px; }',
  )
  await action('reloadThemes')
  await applyExportTheme(env)
  await applyTheme(env, 'child.css')
  await win.waitForFunction(() =>
    [...document.querySelectorAll('head style')].some((s) =>
      s.textContent.includes('margin-top:10px'),
    ),
  )
  const html = await exportHtml(env, 'child.html')
  assert.ok(
    html.includes('article ul > li{'),
    html.match(/article ul[^<]*/)?.[0] || 'missing ul > li',
  )
  assert.ok(html.includes('article h1{margin-top:10px}'))
  assert.deepEqual(env.err, [])
})
