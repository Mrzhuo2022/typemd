// A portable copy travels with its data. When a folder named "data" sits
// beside the executable and can be written, it becomes the user data
// directory: settings, drafts, local history and logs all stay with the
// program. An installed copy has no such folder and keeps the system
// location, and so does a portable one parked somewhere read-only or started
// with an explicit --user-data-dir.
const fs = require('node:fs')
const path = require('node:path')
function userData(app) {
  const system = app.getPath('userData'),
    settled = { dir: system, portable: false }
  if (app.commandLine.hasSwitch('user-data-dir')) return settled
  const dir = path.join(path.dirname(app.getPath('exe')), 'data')
  try {
    if (!fs.statSync(dir).isDirectory()) return settled
    const probe = path.join(dir, `.writable-${process.pid}`)
    fs.writeFileSync(probe, '')
    fs.rmSync(probe)
  } catch {
    return settled
  }
  return { dir, portable: true }
}
module.exports = { userData }
