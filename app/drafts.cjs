const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const files = require('./files.cjs')

// Each window has one ordered stream. Never expose an incomplete recovery
// file, including if a newer snapshot or a successful save supersedes it.
function writer(file) {
  let pending = Promise.resolve(),
    stream
  async function discard() {
    const s = stream
    stream = undefined
    if (!s) return
    try {
      await s.handle.close()
    } finally {
      await fs.rm(s.tmp, { force: true })
    }
  }
  async function write(d) {
    if (d?.chunk !== undefined) {
      if (!stream || stream.id !== d.id) return false
      const s = stream
      try {
        if (
          typeof d.chunk !== 'string' ||
          !d.chunk.length ||
          d.offset !== s.offset ||
          d.chunk.length > s.length - s.offset
        )
          throw Error('草稿的分段长度或顺序不正确')
        s.offset += d.chunk.length
        const last = s.offset === s.length
        await s.handle.writeFile(
          JSON.stringify(d.chunk).slice(1, -1) + (last ? '"}' : ''),
        )
        if (last) {
          await s.handle.sync()
          await s.handle.close()
          await files.replace(s.tmp, file)
          stream = undefined
        }
        return true
      } catch (e) {
        await discard()
        throw e
      }
    }
    await discard()
    if (d?.cancel) return
    if (!d) return fs.rm(file, { force: true })
    await fs.mkdir(path.dirname(file), { recursive: true })
    if (!d.header) return files.atomic(file, JSON.stringify(d))
    const tmp = path.join(
      path.dirname(file),
      '.typemd-' + randomUUID() + '.tmp',
    )
    const handle = await fs.open(tmp, 'wx', 0o600)
    const id = randomUUID()
    stream = { id, handle, tmp, offset: 0, length: d.length }
    try {
      const { text, ...meta } = d.header
      await handle.writeFile(JSON.stringify({ ...meta, text: '' }).slice(0, -2))
      return id
    } catch (e) {
      await discard()
      throw e
    }
  }
  return (d) => (pending = pending.catch(() => {}).then(() => write(d)))
}
module.exports = { writer }
