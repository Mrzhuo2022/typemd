// A small local log for crashes and errors. It records messages and stacks
// but never document text, keeps the last few days, and writes crash entries
// at once because the process may not get another chance to flush.
const fs = require('node:fs')
const path = require('node:path')
const keep = 10
const clip = (value, max = 4000) => String(value ?? '').slice(0, max)
let dir = '',
  file = '',
  pending = [],
  timer = null
function init(root) {
  try {
    dir = path.join(root, 'logs')
    fs.mkdirSync(dir, { recursive: true })
    file = path.join(dir, new Date().toISOString().slice(0, 10) + '.log')
    const old = fs
      .readdirSync(dir)
      .filter((name) => /^\d{4}-\d\d-\d\d\.log$/.test(name))
      .sort()
    for (const name of old.slice(0, Math.max(0, old.length - keep + 1)))
      fs.rmSync(path.join(dir, name), { force: true })
  } catch {}
}
function flush() {
  if (timer) clearTimeout(timer)
  timer = null
  if (!pending.length) return
  const text = pending.join('')
  pending = []
  try {
    fs.appendFileSync(file, text)
  } catch {}
}
function write(kind, message, detail = '', now = false) {
  if (!file) return
  pending.push(
    `${new Date().toISOString()} [${kind}] ${clip(message, 600)}\n` +
      (detail ? clip(detail) + '\n' : ''),
  )
  if (pending.length > 200) pending.splice(0, pending.length - 200)
  if (now) return flush()
  if (!timer) {
    timer = setTimeout(flush, 1000)
    timer.unref?.()
  }
}
module.exports = { init, write, flush, dir: () => dir, file: () => file }
