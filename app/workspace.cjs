const fs = require('node:fs/promises')
const { watch } = require('node:fs')
const path = require('node:path')
const { md } = require('./files.cjs')
const collation = {
  natural: new Intl.Collator('zh', { numeric: true, sensitivity: 'base' }),
  alpha: new Intl.Collator('zh', { numeric: false, sensitivity: 'base' }),
}

function inside(root, file) {
  const rel = path.relative(root, file)
  return (
    !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
  )
}
function validName(name, folder) {
  if (
    !name ||
    /^[.\s]|[.\s]$|[\\/:*?"<>|\u0000-\u001f]/.test(name) ||
    /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)
  )
    throw Error('文件名无效，请勿使用路径、保留名称或特殊符号。')
  if (!folder && !md.test(name))
    throw Error('请使用 Markdown 或文本文件扩展名。')
  return name
}
async function checked(root, file, allowRoot = false) {
  if (
    !path.isAbsolute(root) ||
    !path.isAbsolute(file) ||
    !inside(root, file) ||
    (!allowRoot && !path.relative(root, file))
  )
    throw Error('请选择当前文件夹内的项目')
  const real = await fs.realpath(file)
  if (
    !inside(await fs.realpath(root), real) ||
    (await fs.lstat(file)).isSymbolicLink()
  )
    throw Error('不能通过符号链接修改文件')
  const stat = await fs.stat(file)
  if (!stat.isDirectory() && (!stat.isFile() || !md.test(file)))
    throw Error('只能操作文档和文件夹')
  return stat
}
async function create(root, dir, name, folder) {
  if (!(await checked(root, dir, true)).isDirectory())
    throw Error('目标不是文件夹')
  const target = path.join(dir, validName(name, folder))
  if (folder) await fs.mkdir(target)
  else await fs.writeFile(target, '', { flag: 'wx', mode: 0o600 })
  return target
}
async function duplicate(root, file, name) {
  await checked(root, file)
  const target = path.join(path.dirname(file), validName(name, false))
  await fs.copyFile(file, target, fs.constants.COPYFILE_EXCL)
  return target
}
async function rename(root, file, dir, name, expected) {
  const source = await checked(root, file)
  if (expected && (expected.ino !== source.ino || expected.dev !== source.dev))
    throw Error('原项目已被替换，无法撤销')
  const folder = source.isDirectory()
  if (
    !(await checked(root, dir, true)).isDirectory() ||
    (folder && inside(file, dir))
  )
    throw Error('不能移动到这个位置')
  const target = path.join(dir, validName(name, folder))
  if (file === target) return null
  const exists = await fs.lstat(target).catch((e) => {
    if (e.code !== 'ENOENT') throw e
  })
  if (
    exists &&
    !(
      process.platform === 'win32' &&
      file.toLowerCase() === target.toLowerCase()
    )
  )
    throw Error('已存在同名项目')
  await fs.rename(file, target)
  return { file, target, folder, ino: source.ino, dev: source.dev }
}
async function list(
  dir,
  {
    query = '',
    recursive = false,
    sort = 'natural',
    desc = false,
    group = true,
    previews = false,
    hidden = false,
    others = false,
  } = {},
) {
  const entries = [],
    queue = [dir]
  const term = query.trim().toLowerCase()
  while (queue.length && entries.length < 5000) {
    const base = queue.pop()
    const batch = await fs.readdir(base, { withFileTypes: true }).catch((e) => {
      if (base === dir) throw e
      return []
    })
    for (const item of batch) {
      const { name } = item
      if (
        (!hidden && name.startsWith('.')) ||
        name === 'node_modules' ||
        item.isSymbolicLink()
      )
        continue
      const file = path.join(base, name),
        folder = item.isDirectory()
      if (folder && recursive) {
        queue.push(file)
        continue
      }
      if (
        !folder &&
        (!item.isFile() ||
          (!others && !md.test(name)) ||
          !name.toLowerCase().includes(term))
      )
        continue
      entries.push({
        file,
        name,
        folder,
        dir: base,
        relative: path.relative(dir, file),
      })
      if (entries.length >= 5000) break
    }
  }
  // Avoid opening thousands of descriptors together or reading whole documents for a preview.
  if (sort === 'modified' || sort === 'created' || previews) {
    let next = 0
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        while (next < entries.length) {
          const item = entries[next++]
          try {
            const st = await fs.stat(item.file)
            item.modified = st.mtimeMs
            item.created = st.birthtimeMs
            if (previews && !item.folder && entries.length <= 400) {
              const handle = await fs.open(item.file, 'r')
              try {
                const { buffer, bytesRead } = await handle.read(
                  Buffer.alloc(768),
                  0,
                  768,
                  0,
                )
                item.preview = buffer
                  .subarray(0, bytesRead)
                  .toString('utf8')
                  .replace(/^\ufeff?(?:#+\s+)?[^\n]*\n/g, '')
                  .replace(/[#>*_`~]/g, '')
                  .replace(/\s+/g, ' ')
                  .trim()
                  .slice(0, 120)
              } finally {
                await handle.close()
              }
            }
          } catch {
            /* A file may have disappeared since readdir. */
          }
        }
      }),
    )
  }
  const natural = collation.natural.compare
  return entries.sort((a, b) => {
    const bucket = group
      ? recursive
        ? natural(a.dir, b.dir)
        : Number(b.folder) - Number(a.folder)
      : 0
    const key =
      sort === 'alpha'
        ? collation.alpha.compare(a.name, b.name)
        : sort === 'created' || sort === 'modified'
          ? (a[sort] || 0) - (b[sort] || 0)
          : 0
    return (
      bucket ||
      (desc ? -1 : 1) *
        (key || natural(a.name, b.name) || natural(a.file, b.file))
    )
  })
}

function observers(notify) {
  const watching = new Map()
  let timer
  function schedule() {
    clearTimeout(timer)
    timer = setTimeout(notify, 220)
  }
  function sync(dirs) {
    const keep = new Set(dirs.slice(0, 200))
    for (const [p, w] of watching)
      if (!keep.has(p)) {
        w.close()
        watching.delete(p)
      }
    for (const dir of keep) {
      if (watching.has(dir)) continue
      try {
        const w = watch(dir, { persistent: false }, (_, name) => {
          // Hidden entries refresh too; whether they show is the editor's choice.
          if (name) schedule()
        })
        w.on('error', () => {
          w.close()
          watching.delete(dir)
        })
        watching.set(dir, w)
      } catch {
        /* Unwatchable drives still support manual refresh. */
      }
    }
  }
  return {
    sync,
    close: () => {
      clearTimeout(timer)
      sync([])
    },
  }
}
module.exports = { duplicate, create, inside, rename, checked, list, observers }
