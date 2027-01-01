const { app, net } = require('electron')

const endpoint =
  'https://api.github.com/repos/Mrzhuo2022/typemd/releases/latest'
const releases = 'https://github.com/Mrzhuo2022/typemd/releases'

// Three integers decide which version is newer. Anything else is not a
// version number and never counts as an update.
function newer(current, latest) {
  const parse = (value) => {
    const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(value).trim())
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
  }
  const a = parse(current),
    b = parse(latest)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return b[i] > a[i]
  return false
}

// The menu item and the startup check both call this. Nothing is downloaded
// or installed here; the caller only offers to open the release page.
async function check(fetch = net.fetch, current = app.getVersion()) {
  const response = await fetch(endpoint, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'TypeMD',
    },
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw Error('服务器返回 ' + response.status)
  const release = await response.json()
  const latest = String(release?.tag_name || '').replace(/^v/, '')
  if (!/^\d+\.\d+\.\d+/.test(latest)) throw Error('发行信息缺少版本号')
  return {
    current,
    latest,
    newer: newer(current, latest),
    url:
      typeof release.html_url === 'string' &&
      release.html_url.startsWith('https://')
        ? release.html_url
        : releases,
  }
}
module.exports = { check, newer }
