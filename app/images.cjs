const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { image } = require('./files.cjs')
const { inside } = require('./workspace.cjs')
const max = 40 * 1024 * 1024
// Audio and video are streamed from disk, so they may be far larger.
const media = /\.(mp4|m4v|webm|ogv|mp3|m4a|ogg|wav|flac|opus)$/i
const mediaMax = 1024 * 1024 * 1024
const mimes = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  flac: 'audio/flac',
  opus: 'audio/opus',
}
const slash = (f) => f.split(path.sep).join('/')
const relative = (dir, file) => slash(dir ? path.relative(dir, file) : file)
async function resolve({ dir, url, root }) {
  const decoded = decodeURIComponent(url)
  if (
    !decoded ||
    /^[/\\]{2}/.test(decoded) ||
    (!image.test(decoded) && !media.test(decoded)) ||
    (!dir && !path.isAbsolute(decoded))
  )
    throw Error('无法解析图片路径')
  const file =
    root && decoded.startsWith('/')
      ? path.resolve(dir, root, decoded.slice(1))
      : path.resolve(dir || '.', decoded)
  if (/^[/\\]{2}/.test(file)) throw Error('不支持网络共享地址')
  const stat = await fs.stat(file)
  if (!stat.isFile()) throw Error('无法读取文件')
  if (stat.size > (media.test(file) ? mediaMax : max))
    throw Error(
      media.test(file) ? '音视频不能超过 1 GB' : '请选择 40 MB 以内的图片',
    )
  return file
}
function contentType(file) {
  const ext = path.extname(file).slice(1).toLowerCase()
  return media.test(file)
    ? mimes[ext]
    : 'image/' + (ext === 'svg' ? 'svg+xml' : ext === 'jpg' ? 'jpeg' : ext)
}
async function load(d) {
  const file = await resolve(d)
  if (!image.test(file)) throw Error('请选择 40 MB 以内的图片')
  return (
    'data:' +
    contentType(file) +
    ';base64,' +
    (await fs.readFile(file)).toString('base64')
  )
}
async function assets(doc, folder) {
  const dir = path.dirname(doc)
  const dest = folder || path.parse(doc).name + '.assets'
  if (
    !path.isAbsolute(doc) ||
    path.isAbsolute(dest) ||
    dest.split(/[\\/]/).some((p) => p.startsWith('.') && p !== '.') ||
    dest.includes(':')
  )
    throw Error('图片目录应是文档旁的相对路径')
  const parent = await fs.realpath(dir)
  let current = parent
  for (const part of dest.split(/[\\/]/).filter(Boolean)) {
    current = path.join(current, part)
    await fs.mkdir(current, { mode: 0o700 }).catch((e) => {
      if (e.code !== 'EEXIST') throw e
    })
    if (
      !inside(parent, await fs.realpath(current)) ||
      (await fs.lstat(current)).isSymbolicLink()
    )
      throw Error('图片目录超出文档目录')
  }
  return path.resolve(dir, dest)
}
async function add(doc, folder, file, bytes) {
  const target = await assets(doc, folder)
  const name = file ? path.basename(file) : 'image-' + Date.now() + '.png'
  if (file && !image.test(name)) throw Error('请选择图片文件')
  let dest = path.join(target, name)
  if (file && path.resolve(file) === dest)
    return relative(path.dirname(doc), dest)
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      if (file) await fs.copyFile(file, dest, fs.constants.COPYFILE_EXCL)
      else await fs.writeFile(dest, bytes, { flag: 'wx', mode: 0o600 })
      return relative(path.dirname(doc), dest)
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      dest = path.join(
        target,
        path.parse(name).name +
          '-' +
          randomUUID().slice(0, 6) +
          path.extname(name),
      )
    }
  }
  throw Error('无法创建图片文件')
}

async function picgo(files, port = 36677) {
  if (!files.length) throw Error('没有选中的图片')
  const response = await fetch('http://127.0.0.1:' + port + '/upload', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ list: files }),
  }).catch(() => {
    throw Error('无法连接 PicGo，请确认本机服务已启动。')
  })
  if (!response.ok) throw Error('PicGo 服务返回 ' + response.status)
  const { success, result } = await response.json()
  if (
    !success ||
    !Array.isArray(result) ||
    files.length !== result.length ||
    !result.every(
      (value) =>
        typeof value === 'string' && /^https?:\/\/[^\s<>"\\]+$/i.test(value),
    )
  )
    throw Error('PicGo 返回的链接无效，原文未修改。')
  return result
}
module.exports = { resolve, contentType, load, add, picgo, relative }
