import { call, node, modal, notice } from './shared'
// A named export format with extra arguments, kept for later use.
type Command = { name: string; ext: string; args: string }
function commands(): Command[] {
  try {
    const list = JSON.parse(localStorage.pandocCommands || '[]')
    return Array.isArray(list)
      ? list.filter(
          (c) => c && typeof c.name === 'string' && typeof c.args === 'string',
        )
      : []
  } catch {
    return []
  }
}
export async function pandoc(
  text: string,
  name: string,
  dir: string,
  accept: (doc: any) => Promise<void>,
) {
  const dialog = modal('使用 Pandoc 转换')
  const info = node('p', 'fileParent', '正在检测本机 Pandoc…')
  const config = node('button', '', '选择 Pandoc 程序…')
  const form = node('div', 'setting', '导出格式'),
    choices = document.createElement('select')
  form.append(choices)
  // Extra arguments apply to the next export or import. A format with its
  // arguments can be kept under a name and called up again.
  const extra = node('div', 'setting', '附加参数'),
    args = document.createElement('input')
  args.type = 'text'
  args.setAttribute('aria-label', '附加参数')
  args.placeholder = '如 --toc --reference-doc=模板.docx'
  args.spellcheck = false
  extra.append(args)
  const saved = node('div', 'setting', '自定义命令'),
    picks = document.createElement('select'),
    keep = node('button', '', '保存为命令'),
    remove = node('button', '', '删除命令'),
    naming = document.createElement('input')
  picks.setAttribute('aria-label', '自定义命令')
  naming.type = 'text'
  naming.placeholder = '输入名称后按回车保存'
  naming.setAttribute('aria-label', '命令名称')
  naming.hidden = true
  saved.append(picks, keep, remove, naming)
  const buttons = node('div', 'dialogBar')
  const read = node('button', '', '导入其他格式…'),
    write = node('button', 'primary', '导出…')
  buttons.append(read, write)
  dialog.append(
    info,
    config,
    form,
    extra,
    saved,
    node(
      'p',
      'empty',
      '在本机转换。有附加参数时在文档所在目录运行，可引用其中的图片、模板和过滤器；否则使用沙盒，可能略过外部图片。',
    ),
    buttons,
  )
  let list = commands()
  const store = () => (localStorage.pandocCommands = JSON.stringify(list))
  function refresh() {
    picks.replaceChildren(
      new Option(list.length ? '（未选择）' : '尚未保存命令', ''),
    )
    list.forEach((c, i) =>
      picks.add(new Option(c.name + ' · ' + c.ext, String(i))),
    )
  }
  picks.onchange = () => {
    const c = list[Number(picks.value)]
    if (!c) return
    if (choices.querySelector(`[value="${c.ext}"]`)) choices.value = c.ext
    args.value = c.args
  }
  keep.onclick = () => {
    const current = list[Number(picks.value)]
    if (current) {
      current.ext = choices.value
      current.args = args.value
      store()
      notice('已更新命令「' + current.name + '」')
      return
    }
    if (list.length >= 30) return notice('最多保存 30 个命令')
    naming.hidden = false
    naming.value = ''
    naming.focus()
  }
  naming.onkeydown = (e) => {
    if (e.key === 'Escape') naming.hidden = true
    if (e.key !== 'Enter') return
    const title = naming.value.trim().slice(0, 40)
    if (!title) return
    list.push({ name: title, ext: choices.value, args: args.value })
    store()
    refresh()
    picks.value = String(list.length - 1)
    naming.hidden = true
  }
  remove.onclick = () => {
    const i = Number(picks.value)
    if (!list[i]) return
    list.splice(i, 1)
    store()
    refresh()
  }
  function busy(active: boolean) {
    for (const el of [config, read, write, keep, remove, picks, args])
      el.toggleAttribute('disabled', active)
  }
  function show(result) {
    busy(false)
    if (!result) {
      info.textContent = '未检测到 Pandoc 3 或更高版本'
      for (const el of [read, write, keep, remove, picks, args])
        el.setAttribute('disabled', '')
    } else {
      info.textContent = result.version + ' · ' + result.exe
      info.title = result.exe
    }
  }
  const work = async (kind: string) => {
    busy(true)
    try {
      if (kind === 'config') {
        show(await call('pandocChoose'))
        return
      }
      const result =
        kind === 'write'
          ? await call('pandocExport', {
              text,
              name,
              dir,
              ext: choices.value,
              args: args.value,
            })
          : await call('pandocImport', { args: args.value })
      if (!result) return
      dialog.close()
      if (kind === 'read') await accept(result)
      else {
        localStorage.pandocFormat = choices.value
        localStorage.pandocArgs = args.value
        notice('已导出 ' + result.file)
      }
      if (result.warning) notice(result.warning)
    } catch (e) {
      info.textContent = String(e)
      info.title = String(e)
    } finally {
      if (kind !== 'config') busy(false)
      else config.removeAttribute('disabled')
    }
  }
  config.onclick = () => work('config')
  read.onclick = () => work('read')
  write.onclick = () => work('write')
  refresh()
  busy(true)
  const { formats, installed } = await call('pandocInfo')
  for (const [ext, label] of Object.entries(formats))
    choices.add(new Option(label + ' (.' + ext + ')', ext))
  choices.value = localStorage.pandocFormat || 'epub'
  args.value = localStorage.pandocArgs || ''
  show(installed)
}
