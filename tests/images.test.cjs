const fs = require('node:fs/promises'),
  path = require('node:path'),
  http = require('node:http')
const { launch } = require('./launch.cjs')
const test = require('node:test'),
  assert = require('node:assert/strict')
const images = require('../app/images.cjs')
test('local image manager handles escaped paths, copies references once, excludes fenced code, undo', async (t) => {
  const src =
    '# 图片\n\n![A](image%20%23.png)\n\n![B](image%20%23.png)\n\n```md\n![A](hidden.png)\n```\n'
  const { win, root, action, until, read, press, err } = await launch(
    t,
    '图稿.md',
    src,
  )
  await fs.copyFile('build/icon.png', path.join(root, 'image #.png'))
  await action('manageImages')
  assert.equal(await win.locator('.assetRow').count(), 1)
  await win.locator('.assetRow input').check()
  await win.getByText('复制到图片目录').click()
  await win.waitForSelector('.image img')
  await press('Control+s')
  const name = encodeURIComponent('图稿') + '.assets/image%20%23.png'
  await until('图稿.md', name)
  assert.equal((await read('图稿.md')).split(name).length, 3)
  assert.deepEqual(await fs.readdir(path.join(root, '图稿.assets')), [
    'image #.png',
  ])
  await press('Control+z')
  await press('Control+s')
  await until('图稿.md', '![A](image%20%23.png)')
  assert.equal(await read('图稿.md'), src)
  assert.deepEqual(err, [])
})
test('automatic copies respect document-local YAML directories and keep same-name originals', async (t) => {
  const { win, root, action, until, press, err, doc } = await launch(
    t,
    '草稿.md',
    '---\ntypora-copy-images-to: pictures\n---\n\n',
  )
  await action('settings')
  for (const label of ['插入本地图片', '允许使用 YAML'])
    await win
      .locator('dialog label')
      .filter({ hasText: label })
      .locator('select')
      .selectOption('true')
  await press('Escape')
  await press('Control+End')
  await action('chooseImage', path.resolve('build/icon.png'))
  await win.waitForFunction(() =>
    document.querySelector('#title').textContent.includes('●'),
  )
  await press('Enter')
  await press('Control+s')
  await until('草稿.md', '![icon.png](pictures/icon.png)')
  await win.waitForSelector('.image img')
  await images.add(doc, 'pictures', path.resolve('build/icon.png'))
  assert.equal((await fs.readdir(path.join(root, 'pictures'))).length, 2)
  await assert.rejects(
    images.add(doc, '../escape', path.resolve('build/icon.png')),
  )
  assert.deepEqual(err, [])
})
test('PicGo loopback request and validation (mock only, no files sent)', async (t) => {
  let body
  const server = http.createServer((req, res) => {
    let content = ''
    req.on('data', (chunk) => (content += chunk))
    req.on('end', () => {
      body = JSON.parse(content)
      res.end(
        JSON.stringify({
          success: true,
          result: ['https://example.invalid/preview.png'],
        }),
      )
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const port = server.address().port
  assert.deepEqual(await images.picgo(['/sample.png'], port), [
    'https://example.invalid/preview.png',
  ])
  assert.deepEqual(body, { list: ['/sample.png'] })
  await assert.rejects(images.picgo(['/one.png', '/two.png'], port))
  await assert.rejects(images.picgo([], port))
})
