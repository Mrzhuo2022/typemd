const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path')
const files = require('../app/files.cjs')
const lib = require('../app/library.cjs')
test('retry transient file locks, preserving external edits during the wait', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-retry-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const file = path.join(root, '写作.md')
  await fs.writeFile(file, '初稿')
  // atomic() resolves symlinks and short names before it renames.
  const target = await fs.realpath(file)
  const original = fs.rename
  let n = 0
  t.mock.method(fs, 'rename', async (source, to) => {
    if (to === target) {
      n++
      if (n === 3) await fs.writeFile(file, '外部修改')
      if (n !== 2) throw Object.assign(new Error('busy'), { code: 'EPERM' })
    }
    return original(source, target)
  })
  assert.equal(
    await files.atomic(file, '校对', await files.version(file)),
    true,
  )
  assert.equal(await fs.readFile(file, 'utf8'), '校对')
  assert.equal(
    await files.atomic(file, '定稿', await files.version(file)),
    false,
  )
  assert.equal(await fs.readFile(file, 'utf8'), '外部修改')
  assert.equal(n, 3)
  assert.deepEqual(await fs.readdir(root), ['写作.md'])
})
test('history and content search', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-history-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const file = path.join(root, '文稿.md')
  await fs.writeFile(file, '第一行\r\n第二行')
  const { hits } = await lib.search(
    root,
    '第二行',
    new AbortController().signal,
  )
  assert.equal(hits[0].pos, 4)
  await lib.record(root, await files.read(file))
  await fs.writeFile(file, '改过的版本')
  const [name] = await lib.versions(root, file)
  assert.equal((await lib.restore(root, file, name)).text, '第一行\r\n第二行')
  assert.equal(await fs.readFile(file, 'utf8'), '改过的版本')
})
test('UTF-8 BOM, CRLF, competing writers and deletions', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'typemd-files-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const file = path.join(root, '日记.md')
  await fs.writeFile(file, '\ufeff# 日记\r\n\r\n天气')
  const doc = await files.read(file)
  assert.equal(doc.bom, true)
  assert.equal(doc.eol, 'CRLF')
  const saved = await files.save({ ...doc, text: '# 记录\n\n☀️' })
  assert.equal(await fs.readFile(file, 'utf8'), '\ufeff# 记录\r\n\r\n☀️')
  assert.equal((await files.save(doc)).conflict, true)
  assert.equal((await files.read(file)).version, saved.version)
  assert.deepEqual(await fs.readdir(root), ['日记.md'])
  const attempts = await Promise.all(
    ['版本 A', '版本 B'].map((text) => files.save({ ...doc, ...saved, text })),
  )
  assert.equal(attempts.filter((v) => v.conflict).length, 1)
  await fs.unlink(file)
  assert.equal((await files.save({ ...doc, ...saved })).conflict, true)
  await fs.writeFile(file, Buffer.from([0xff, 0xa1]))
  // Not UTF-8 and no byte order mark: the reader chooses the encoding.
  assert.deepEqual(await files.read(file), { needEncoding: true, file })
  await assert.rejects(files.read(file, false, 'UTF-8'), /UTF-8/)
})
