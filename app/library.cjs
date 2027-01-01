const { Worker } = require('node:worker_threads')
const { pattern } = require('./matcher.cjs')
const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash, randomUUID } = require('node:crypto')
const files = require('./files.cjs')

function searchInWorker({ dir, query, options }, signal) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'folder-worker.cjs'), {
      workerData: { dir, query, options },
    })
    let done = false
    const abort = () => finish({ result: { hits: [], skipped: 0 } })
    const timer = setTimeout(
      () => finish({ error: '搜索耗时过长，请缩小文件夹范围或简化表达式' }),
      15000,
    )
    function finish({ result, error }) {
      if (done) return
      done = true
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      worker.terminate().catch(() => {})
      if (error) reject(Error(error))
      else resolve(result)
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.once('message', finish)
    worker.once('error', (error) => finish({ error: error.message }))
    worker.once('exit', () => finish({ error: '搜索进程已退出' }))
    if (signal.aborted) abort()
  })
}
async function search(dir, query, signal, options = {}) {
  if (!query) return { hits: [], skipped: 0 }
  const re = pattern(query, options),
    hits = []
  const after =
    options.cursor && typeof options.cursor.file === 'string'
      ? { file: options.cursor.file, pos: Number(options.cursor.pos) || 0 }
      : null
  const pageSize = Math.min(
    10000,
    Math.max(1, Math.floor(Number(options.limit) || 200)),
  )
  // Stop a little before the worker's hard timeout and return what was
  // found, so slow disks show partial pages instead of losing everything.
  const budget = Math.min(
    14000,
    Math.max(500, Number(options.budgetMs) || 12000),
  )
  const startedAt = Date.now()
  let skipped = 0,
    partial = false,
    limited = false,
    filesSeen = 0,
    lastFile = '',
    lastPos = 0,
    lastScanned = ''
  // Depth-first over name-sorted entries matches segment-wise path order,
  // so a {file, pos} cursor resumes without re-reading earlier files. A
  // negative pos means the cursor file itself is finished too.
  const compareFile = (a, b) => {
    const sa = a.split(path.sep),
      sb = b.split(path.sep)
    for (let i = 0; i < Math.min(sa.length, sb.length); i++)
      if (sa[i] !== sb[i]) return sa[i] < sb[i] ? -1 : 1
    return sa.length - sb.length
  }
  async function walkDir(base) {
    let entries
    try {
      entries = await fs.readdir(base, { withFileTypes: true })
      entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    } catch {
      skipped++
      return
    }
    for (const entry of entries) {
      if (signal.aborted || partial || limited) return
      if (++filesSeen % 32 === 0 && Date.now() - startedAt > budget) {
        partial = true
        return
      }
      if (
        entry.name.startsWith('.') ||
        entry.name === 'node_modules' ||
        entry.isSymbolicLink()
      )
        continue
      const file = path.join(base, entry.name)
      if (entry.isDirectory()) {
        await walkDir(file)
        continue
      }
      if (!entry.isFile() || !files.md.test(file)) continue
      if (after && compareFile(file, after.file) < 0) continue
      if (after && after.pos < 0 && file === after.file) continue
      try {
        const active =
          options.current && path.relative(file, options.current.file) === ''
        if (
          (active
            ? Buffer.byteLength(options.current.text)
            : (await fs.stat(file)).size) >
          16 * 1024 * 1024
        ) {
          skipped++
          continue
        }
        const data = active ? options.current : await files.searchText(file)
        if (typeof data.text !== 'string') {
          skipped++
          continue
        }
        const text = data.text.replace(/\r\n?/g, '\n')
        let line = 1,
          last = 0
        for (const match of text.matchAll(re)) {
          if (signal.aborted || limited || partial) return
          const pos = match.index,
            end = pos + match[0].length
          if (after && file === after.file && pos < after.pos) continue
          for (let i = last; i < pos; i++) if (text.charCodeAt(i) === 10) line++
          last = pos
          const start = Math.max(0, pos - 24)
          const snippet = text
            .slice(start, Math.min(end, pos + 96) + 45)
            .replace(/[\r\n\t]/g, ' ')
          hits.push({
            file: active ? options.current.file : file,
            version: active ? null : data.version,
            pos,
            end,
            line,
            snippet,
            highlight: pos - start,
            name: path.relative(dir, file),
            encoding: active
              ? options.current.encoding || null
              : data.encoding || null,
          })
          lastFile = file
          lastPos = end
          if (hits.length >= pageSize) {
            limited = true
            return
          }
        }
        lastScanned = file
      } catch {
        skipped++
      }
    }
  }
  await walkDir(dir)
  // A page cut by the time budget resumes after the last file it finished
  // reading, hits or not, so slow files never make a page repeat itself.
  const nextCursor = limited
    ? { file: lastFile, pos: lastPos }
    : partial && lastScanned
      ? { file: lastScanned, pos: -1 }
      : null
  if (limited) return { hits, limit: true, skipped, more: true, nextCursor }
  if (partial)
    return {
      hits,
      partial: true,
      skipped,
      more: !!nextCursor,
      nextCursor,
    }
  return { hits, skipped, nextCursor }
}
function folder(root, file) {
  return path.join(
    root,
    'versions',
    createHash('sha256').update(path.resolve(file)).digest('hex'),
  )
}
async function versions(root, file) {
  const dir = folder(root, file)
  return (await fs.readdir(dir).catch(() => []))
    .filter((name) => /^\d+-[\da-f-]+\.md$/.test(name))
    .sort()
    .reverse()
}
async function record(root, doc) {
  if (!doc.file || !doc.version) return
  const dir = folder(root, doc.file)
  const data = await fs.readFile(doc.file)
  if (createHash('sha256').update(data).digest('hex') !== doc.version) return
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
  await files.atomic(
    path.join(dir, Date.now() + '-' + randomUUID() + '.md'),
    data,
  )
  let bytes = 0,
    index = 0
  for (const name of await versions(root, doc.file)) {
    const entry = path.join(dir, name)
    bytes += (await fs.stat(entry)).size
    if (++index > 12 || (index > 1 && bytes > 50 * 1024 * 1024))
      await fs.rm(entry, { force: true })
  }
}
async function restore(root, file, name) {
  if (!(await versions(root, file)).includes(name)) throw Error('版本已不存在')
  return files.read(path.join(folder(root, file), name))
}
module.exports = { searchInWorker, search, versions, record, restore }
