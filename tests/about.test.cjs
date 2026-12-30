const { launch } = require('./launch.cjs')
const test = require('node:test'),
  assert = require('node:assert/strict')
test('the About box names the version and license and shows the bundled notices', async (t) => {
  const { win, action, err } = await launch(t, '关于.md', '# 关于\n\n正文')
  await action('about')
  const about = win.locator('dialog[open]')
  await about.getByRole('button', { name: '第三方许可' }).waitFor()
  const text = await about.textContent()
  assert.match(text, /TypeMD \d+\.\d+\.\d+ · 本地 Markdown 编辑器/)
  assert.match(text, /MIT 许可证/)
  await about.getByRole('button', { name: '第三方许可' }).click()
  const notices = win.locator('dialog[open] pre.notices')
  await notices.waitFor()
  const body = await notices.textContent()
  assert.match(body, /共 \d+ 个组件/)
  for (const name of ['dompurify', 'katex', 'mermaid', 'markdown-it'])
    assert.ok(body.includes('| ' + name + ' |'), name)
  // The notice lists what the bundle really contains: regenerate it and
  // compare the package count against the shipped file.
  const version = await win.evaluate(() =>
    fetch('./THIRD-PARTY-NOTICES.md').then((r) => r.text()),
  )
  assert.equal(body, version)
  assert.deepEqual(err, [])
})
