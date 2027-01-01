const { launch } = require('./launch.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const { newer } = require('../app/update.cjs')

test('version numbers compare as three integers', () => {
  assert.equal(newer('0.10.0', '0.10.1'), true)
  assert.equal(newer('0.10.0', 'v1.0.0'), true)
  assert.equal(newer('0.10.0', '0.9.9'), false)
  assert.equal(newer('0.10.0', 'v0.10.0'), false)
  assert.equal(newer('0.10.0', '0.10.0-beta.1'), false)
  assert.equal(newer('0.10.0', 'nightly'), false)
})

test('checking for updates asks GitHub only on request and reports the result', async (t) => {
  const { app, action, win, err } = await launch(t, '笔记.md', '正文')
  const version = await app.evaluate(({ app }) => app.getVersion())
  await app.evaluate(({ dialog, net, shell }) => {
    globalThis.asked = []
    globalThis.calls = []
    globalThis.opened = []
    dialog.showMessageBox = async (parent, options) => {
      globalThis.asked.push(options)
      return { response: 0 }
    }
    shell.openExternal = async (url) => globalThis.opened.push(url)
    net.fetch = async (url, init) => {
      globalThis.calls.push({ url, init })
      return new Response(
        JSON.stringify({
          tag_name: 'v99.0.0',
          html_url: 'https://example.org/rel',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
  })
  const state = () =>
    app.evaluate(() => ({
      asked: globalThis.asked.map((o) => ({
        message: o.message,
        detail: o.detail,
        buttons: o.buttons,
      })),
      calls: globalThis.calls.map((c) => c.url),
      opened: globalThis.opened,
    }))
  const until = async (count) => {
    for (let i = 0; i < 50 && (await state()).asked.length < count; i++)
      await win.waitForTimeout(100)
    return state()
  }
  // Nothing asks before the menu item does.
  await win.waitForTimeout(300)
  assert.deepEqual((await state()).calls, [])
  await win.locator('nav').getByText('帮助').click()
  await win.locator('#popup').getByText('检查更新…').click()
  let now = await until(1)
  assert.deepEqual(now.calls, [
    'https://api.github.com/repos/Mrzhuo2022/typemd/releases/latest',
  ])
  assert.equal(now.asked[0].message, '发现新版本 99.0.0')
  assert.deepEqual(now.asked[0].buttons, ['下载', '取消'])
  assert.match(now.asked[0].detail, new RegExp('当前版本 ' + version))
  for (let i = 0; i < 50 && !(await state()).opened.length; i++)
    await win.waitForTimeout(100)
  assert.deepEqual((await state()).opened, ['https://example.org/rel'])

  // The latest release is the one in use.
  await app.evaluate(({ net }, tag) => {
    globalThis.asked = []
    globalThis.opened = []
    net.fetch = async () =>
      new Response(JSON.stringify({ tag_name: tag }), { status: 200 })
  }, 'v' + version)
  await action('update')
  now = await until(1)
  assert.equal(now.asked[0].message, 'TypeMD 已是最新版本')
  assert.deepEqual(now.opened, [])

  // A refused request is reported, not swallowed.
  await app.evaluate(({ net }) => {
    globalThis.asked = []
    net.fetch = async () => new Response('', { status: 403 })
  })
  await action('update')
  now = await until(1)
  assert.equal(now.asked[0].message, '无法检查更新')
  assert.equal(now.asked[0].detail, '服务器返回 403')
  assert.deepEqual(err, [])
})
