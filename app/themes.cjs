const fs = require('node:fs/promises')
const path = require('node:path')
const { atomic } = require('./files.cjs')
const limit = 2 * 1024 * 1024
async function list(dir) {
  await fs.mkdir(dir, { recursive: true })
  const entries = await fs.readdir(dir, { withFileTypes: true })
  return entries
    .filter(
      (e) => e.isFile() && /\.css$/i.test(e.name) && !e.name.startsWith('.'),
    )
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, 'zh'))
}
async function css(file) {
  if ((await fs.stat(file)).size > limit) throw Error('主题文件大于 2 MB')
  return (await fs.readFile(file, 'utf8')).replace(/^\ufeff/, '')
}
async function load(dir, name) {
  if (!(await list(dir)).includes(name)) throw Error('主题不存在，请重新选择')
  return css(path.join(dir, name))
}
async function install(dir, file) {
  const name = path.basename(file)
  if (!/^[^.].+\.css$/i.test(name) && !/^[^.]\.css$/i.test(name))
    throw Error('请选择 CSS 文件')
  const content = await css(file)
  await fs.mkdir(dir, { recursive: true })
  if (!content.trim()) throw Error('不能导入空样式表')
  const target = path.join(dir, name)
  if (path.resolve(file) === target) return name
  if ((await list(dir)).some((p) => p.toLowerCase() === name.toLowerCase()))
    throw Error('已有同名主题，请改名或在主题目录中直接编辑')
  if (!(await atomic(target, content, null))) throw Error('主题已存在')
  return name
}
module.exports = { list, load, install }
