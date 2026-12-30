const { launch } = require('./launch.cjs')
const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs/promises'),
  path = require('node:path')
const { writer } = require('../app/drafts.cjs')
test('moving rendered content by editing an earlier heading or paragraph preserves links, task markers and footnote positions', async (t) => {
  let raw =
    '# 开始\n\n一段文字\n\n前文[^a]，还有[^a]。\n\n- [ ] 核对\n\n[原链接](local.md)\n\n[^a]: 提示'
  const { win, action, press, read, until, err } = await launch(
    t,
    '定位.md',
    raw,
  )
  await press('End')
  await win.keyboard.insertText('添加一段标题')
  raw = raw.replace('开始', '开始添加一段标题')
  await win.locator('.check input').click()
  raw = raw.replace('[ ]', '[x]')
  await action('jump', raw.indexOf('文字'))
  await win.keyboard.insertText('**新的**')
  raw = raw.replace('文字', '**新的**文字')
  await win.locator('[data-href="local.md"]').click({ button: 'right' })
  await win.getByLabel('显示文字', { exact: true }).fill('新链接')
  await win.locator('dialog .primary').click()
  raw = raw.replace('原链接', '新链接')
  await action('jump', raw.indexOf('标题'))
  await win.keyboard.insertText('较长的')
  raw = raw.replace('标题', '较长的标题')
  await win.locator('.noteRef').last().hover()
  await win.getByText('转到脚注').click()
  await press('Control+Home')
  await win.locator('.noteLabel').click()
  await win.keyboard.insertText('完')
  await press('Control+s')
  await until('定位.md', '完')
  assert.equal(await read('定位.md'), raw.replace('还有[^a]', '还有[^a]完'))
  assert.deepEqual(err, [])
})
test('incomplete, out-of-order and superseded draft writes preserve the last complete snapshot', async (t) => {
  const root = await fs.mkdtemp(
    path.join(require('node:os').tmpdir(), 'typemd-drafts-'),
  )
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const file = path.join(root, 'draft.json')
  const send = writer(file)
  const header = { file: 'quoted".md', text: '' }
  await send({ ...header, text: 'prior' })
  const id = await send({ header, length: 6 })
  await send({ id, chunk: '甲', offset: 0 })
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).text, 'prior')
  await assert.rejects(send({ id, chunk: '乙', offset: 3 }))
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).text, 'prior')
  const b = await send({ header, length: 3 })
  const c = await send({ header, length: 2 })
  assert.equal(await send({ id: b, chunk: 'old', offset: 0 }), false)
  await send({ id: c, chunk: '新的', offset: 0 })
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), {
    ...header,
    text: '新的',
  })
  const d = await send({ header, length: 3 })
  await send(null)
  assert.equal(await send({ id: d, chunk: 'old', offset: 0 }), false)
  assert.deepEqual(await fs.readdir(root), [])
})
test('large draft through real IPC preserves emoji across chunk boundary, escapes and line breaks, save clears it', async (t) => {
  const raw =
    '中文"\\\n'.repeat(13107) +
    '🚲\n' +
    '走过桥，看远处的山。\n\n'.repeat(20000)
  assert.equal(raw.indexOf('🚲'), 65535)
  const { root, win, press, read, until, err } = await launch(t, '长稿.md', raw)
  await press('Control+End')
  await win.keyboard.insertText('续写')
  const dir = path.join(root, 'drafts')
  let file
  for (let i = 0; i < 120 && !file; i++) {
    await win.waitForTimeout(100)
    file = (await fs.readdir(dir).catch(() => [])).find((n) =>
      n.endsWith('.json'),
    )
  }
  assert.ok(file, await win.locator('#notice').textContent())
  const recovered = JSON.parse(await fs.readFile(path.join(dir, file), 'utf8'))
  const correct = recovered.text === raw + '续写'
  assert.ok(correct, 'recovered draft must match exactly')
  await press('Control+s')
  await until('长稿.md', '续写')
  assert.ok((await read('长稿.md')) === recovered.text)
  for (let i = 0; i < 50 && (await fs.readdir(dir)).length; i++)
    await win.waitForTimeout(100)
  assert.deepEqual(await fs.readdir(dir), [])
  assert.deepEqual(err, [])
})
