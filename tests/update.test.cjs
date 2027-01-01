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

test('the menu item checks GitHub on request and reports the result', async (t) => {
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
  // The test launch turns the startup check off, so nothing asks before the
  // menu item does.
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

test('the startup check announces a newer release and opens the download page', async (t) => {
  let version = ''
  const { app, win, err } = await launch(t, '笔记.md', '正文', undefined, {
    autoUpdate: true,
    updateDelay: 200,
    // Install stubs before renderer init so the timer can never hit real
    // GitHub or show an unstubbed dialog regardless of machine speed.
    beforeReady: async (app) => {
      version = await app.evaluate(({ app }) => app.getVersion())
      await app.evaluate(({ dialog, net, shell }) => {
        const realFetch = net.fetch.bind(net)
        globalThis.asked = []
        globalThis.calls = []
        globalThis.opened = []
        dialog.showMessageBox = async (parent, options) => {
          globalThis.asked.push(options)
          return { response: 0 }
        }
        shell.openExternal = async (url) => globalThis.opened.push(url)
        net.fetch = async (url, options) => {
          const href = typeof url === 'string' ? url : url.url
          if (!href.startsWith('https://api.github.com/'))
            return realFetch(url, options)
          globalThis.calls.push(href)
          return new Response(
            JSON.stringify({
              tag_name: 'v99.0.0',
              html_url: 'https://example.org/rel',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
      })
    },
  })
  const state = () =>
    app.evaluate(() => ({
      asked: globalThis.asked.map((o) => ({
        message: o.message,
        detail: o.detail,
        buttons: o.buttons,
      })),
      calls: globalThis.calls,
      opened: globalThis.opened,
    }))
  let now = await state()
  for (let i = 0; i < 80 && !now.opened.length; i++) {
    await win.waitForTimeout(100)
    now = await state()
  }
  assert.deepEqual(now.calls, [
    'https://api.github.com/repos/Mrzhuo2022/typemd/releases/latest',
  ])
  assert.equal(now.asked.length, 1)
  assert.equal(now.asked[0].message, '发现新版本 99.0.0')
  assert.deepEqual(now.asked[0].buttons, ['下载', '取消'])
  assert.match(now.asked[0].detail, new RegExp('当前版本 ' + version))
  assert.deepEqual(now.opened, ['https://example.org/rel'])
  assert.deepEqual(err, [])
})

test('the startup check stays quiet when the latest release is already in use', async (t) => {
  const { app, win, err } = await launch(t, '笔记.md', '正文', undefined, {
    autoUpdate: true,
    updateDelay: 200,
    beforeReady: async (app) => {
      await app.evaluate(({ dialog, net, app }) => {
        const realFetch = net.fetch.bind(net)
        const tag = 'v' + app.getVersion()
        globalThis.calls = []
        globalThis.asked = []
        dialog.showMessageBox = async (parent, options) => {
          globalThis.asked.push(options)
          return { response: 0 }
        }
        net.fetch = async (url, options) => {
          const href = typeof url === 'string' ? url : url.url
          if (!href.startsWith('https://api.github.com/'))
            return realFetch(url, options)
          globalThis.calls.push(href)
          return new Response(JSON.stringify({ tag_name: tag }), {
            status: 200,
          })
        }
      })
    },
  })
  let calls = []
  for (let i = 0; i < 80 && !calls.length; i++) {
    await win.waitForTimeout(100)
    calls = await app.evaluate(() => globalThis.calls)
  }
  assert.deepEqual(calls, [
    'https://api.github.com/repos/Mrzhuo2022/typemd/releases/latest',
  ])
  await win.waitForTimeout(400)
  assert.deepEqual(await app.evaluate(() => globalThis.asked), [])
  assert.deepEqual(err, [])
})

test('turning off the startup check cancels it and is remembered', async (t) => {
  const { app, win, action, press, read, err } = await launch(
    t,
    '笔记.md',
    '正文',
    undefined,
    {
      autoUpdate: true,
      // Wide enough that slow machines finish the settings before it fires.
      updateDelay: 6000,
      beforeReady: async (app) => {
        await app.evaluate(({ dialog, net }) => {
          const realFetch = net.fetch.bind(net)
          globalThis.calls = []
          dialog.showMessageBox = async () => ({ response: 1 })
          net.fetch = (url, options) => {
            const href = typeof url === 'string' ? url : url.url
            if (!href.startsWith('https://api.github.com/'))
              return realFetch(url, options)
            // Never answers, so a timer that survives shows in calls and
            // can never reach the dialog.
            globalThis.calls.push(href)
            return new Promise(() => {})
          }
        })
      },
    },
  )
  const startedAt = Date.now()
  await action('settings')
  await win
    .getByLabel('启动时检查更新', { exact: true })
    .selectOption(JSON.stringify(false))
  await press('Escape')
  for (
    let i = 0;
    i < 40 && (await read('auto-update.txt').catch(() => '')) !== '关闭';
    i++
  )
    await win.waitForTimeout(100)
  assert.equal(await read('auto-update.txt'), '关闭')
  // Outlive the timer, which started before launch returned.
  for (let i = 0; i < 90 && Date.now() - startedAt < 6700; i++)
    await win.waitForTimeout(100)
  assert.deepEqual(await app.evaluate(() => globalThis.calls), [])
  assert.deepEqual(err, [])
})

test('a window opened later in the session does not check again', async (t) => {
  const { app, win, action, err } = await launch(
    t,
    '笔记.md',
    '正文',
    undefined,
    {
      autoUpdate: true,
      updateDelay: 200,
      beforeReady: async (app) => {
        await app.evaluate(({ dialog, net, app }) => {
          const realFetch = net.fetch.bind(net)
          const tag = 'v' + app.getVersion()
          globalThis.calls = []
          globalThis.asked = []
          dialog.showMessageBox = async (parent, options) => {
            globalThis.asked.push(options)
            return { response: 1 }
          }
          net.fetch = async (url, options) => {
            const href = typeof url === 'string' ? url : url.url
            if (!href.startsWith('https://api.github.com/'))
              return realFetch(url, options)
            globalThis.calls.push(href)
            return new Response(JSON.stringify({ tag_name: tag }), {
              status: 200,
            })
          }
        })
      },
    },
  )
  const calls = () => app.evaluate(() => globalThis.calls)
  for (let i = 0; i < 80 && !(await calls()).length; i++)
    await win.waitForTimeout(100)
  assert.equal((await calls()).length, 1)
  const next = app.waitForEvent('window')
  await action('window')
  const second = await next
  await second.waitForSelector('.cm-content')
  // Long enough for a second window's timer to have fired.
  await win.waitForTimeout(1500)
  assert.equal((await calls()).length, 1)
  assert.deepEqual(await app.evaluate(() => globalThis.asked), [])
  assert.deepEqual(err, [])
})

test('disabling the startup check during an in-flight request prevents the dialog', async (t) => {
  const { app, win, action, press, read, err } = await launch(
    t,
    '笔记.md',
    '正文',
    undefined,
    {
      autoUpdate: true,
      updateDelay: 200,
      beforeReady: async (app) => {
        await app.evaluate(({ dialog, net }) => {
          const realFetch = net.fetch.bind(net)
          globalThis.asked = []
          globalThis.fetchStarted = false
          dialog.showMessageBox = async () => {
            globalThis.asked.push(1)
            return { response: 1 }
          }
          net.fetch = async (url, options) => {
            const href = typeof url === 'string' ? url : url.url
            if (!href.startsWith('https://api.github.com/'))
              return realFetch(url, options)
            return new Promise((resolve) => {
              globalThis.releaseFetch = resolve
              globalThis.fetchStarted = true
            })
          }
        })
      },
    },
  )
  for (
    let i = 0;
    i < 50 && !(await app.evaluate(() => globalThis.fetchStarted));
    i++
  )
    await win.waitForTimeout(50)
  assert.ok(await app.evaluate(() => globalThis.fetchStarted), '请求已开始')

  await action('settings')
  await win
    .getByLabel('启动时检查更新', { exact: true })
    .selectOption(JSON.stringify(false))
  await press('Escape')
  for (
    let i = 0;
    i < 40 && (await read('auto-update.txt').catch(() => '')) !== '关闭';
    i++
  )
    await win.waitForTimeout(100)
  assert.equal(await read('auto-update.txt'), '关闭')

  await app.evaluate(() => {
    globalThis.releaseFetch(
      new Response(
        JSON.stringify({
          tag_name: 'v99.0.0',
          html_url: 'https://example.org/rel',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
  })
  await win.waitForTimeout(500)
  assert.deepEqual(await app.evaluate(() => globalThis.asked), [])
  assert.deepEqual(err, [])
})
