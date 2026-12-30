import { call, mac, modal, node, notice } from './shared'
export async function spelling() {
  const {
    languages,
    current,
    words,
  }: { languages: string[]; current: string; words: string[] } =
    await call('spellingInfo')
  const dialog = modal('拼写检查')
  const box = node('div', 'spellOptions')
  const row = node('label', 'setting', '检查语言')
  const select = document.createElement('select')
  select.setAttribute('aria-label', '检查语言')
  select.add(new Option('关闭', ''))
  const names = new Intl.DisplayNames('zh-CN', { type: 'language' })
  for (const code of languages) {
    let label = code
    try {
      label = mac ? '跟随系统' : names.of(code) || code
    } catch {}
    select.add(new Option(label, code))
  }
  select.value = current
  row.append(select)
  box.append(
    row,
    node(
      'p',
      '',
      mac
        ? '使用 macOS 系统词典。右键点按带下划线的单词可查看建议。'
        : '首次使用某种语言可能需要联网下载词典。右键单击标红的单词可查看建议或将它加入词典。',
    ),
  )
  if (words.length) {
    const details = document.createElement('details')
    const summary = node('summary')
    const list = node('div', 'spellWords')
    const count = () => {
      summary.textContent = '个人词典（' + list.childElementCount + '）'
    }
    for (const word of words) {
      const entry = node('div', 'setting', word)
      const del = node('button', '', '移除')
      del.setAttribute('aria-label', '移除 ' + word)
      del.onclick = async () => {
        try {
          await call('removeSpelling', word)
          entry.remove()
          count()
        } catch (e) {
          notice(e)
        }
      }
      entry.append(del)
      list.append(entry)
    }
    count()
    details.append(summary, list)
    box.append(details)
  }
  const bar = node('div', 'dialogBar'),
    close = node('button', '', '取消'),
    save = document.createElement('button')
  save.textContent = '应用'
  save.className = 'primary'
  close.onclick = () => dialog.close()
  save.onclick = async () => {
    save.disabled = true
    try {
      await call('setSpelling', select.value)
      if (box.isConnected) dialog.close()
    } catch (e) {
      notice(e)
    } finally {
      save.disabled = false
    }
  }
  bar.append(close, save)
  dialog.append(box, bar)
  select.focus()
}
