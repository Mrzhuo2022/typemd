import { mapped } from './navigation'
import { call, ctx, emit, node, modal, basename } from './shared'
import { locations } from './files'
import { icon } from './ui'

function rank(path: string, query: string) {
  const name = basename(path).toLowerCase()
  if (!query) return 0
  if (name === query) return 2000
  if (name.startsWith(query)) return 1000 - name.length / 100
  if (name.includes(query)) return 600 - name.indexOf(query)
  if (path.toLowerCase().includes(query)) return 400
  let pos = -1,
    cost = 0
  for (const char of query) {
    const next = name.indexOf(char, pos + 1)
    if (next < 0) return -1
    cost += next - pos - 1
    pos = next
  }
  return 200 / (1 + cost)
}
export async function quick(root: string, recent: string[]) {
  const d = modal('快速打开'),
    input = document.createElement('input'),
    list = node('div', 'results quick')
  input.placeholder = '输入文件名，或用 # 查找当前文档标题'
  input.setAttribute('aria-label', '快速打开')
  d.append(input, list)
  input.focus()
  const folders = locations(),
    all = new Set([...recent, ...folders])
  let cursor = 0
  function choose(index: number) {
    const rows = list.querySelectorAll('button')
    if (!rows.length) return
    rows[cursor]?.classList.remove('highlighted')
    cursor = (index + rows.length) % rows.length
    rows[cursor].classList.add('highlighted')
    rows[cursor].scrollIntoView({ block: 'nearest' })
  }
  function update() {
    const q = input.value.toLowerCase().trim()
    const fragment = document.createDocumentFragment()
    function row(
      label: string,
      sub: string,
      ico: string,
      action: (other: boolean) => void,
    ) {
      const b = node('button', 'quickRow')
      const caption = node('span', '', label)
      caption.append(node('small', '', sub))
      b.append(icon(ico, 17), caption)
      b.onclick = (e) => {
        d.close()
        action(e.ctrlKey || e.metaKey)
      }
      fragment.append(b)
    }
    if (q.startsWith('#')) {
      const query = q.slice(1).trim()
      let count = 0
      for (const h of ctx.headings) {
        if (!h.title.toLowerCase().includes(query)) continue
        const pos = mapped(h.pos)
        row(h.title, '标题 ' + h.depth, 'h2', () => emit('jump', pos))
        if (++count === 100) break
      }
    } else {
      const matches = Array.from(all)
        .map((file) => ({ file, score: rank(file, q) }))
        .filter((item) => item.score >= 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 100)
      for (const { file } of matches)
        row(
          basename(file),
          file,
          folders.includes(file) ? 'folder' : 'file',
          (other) => emit(other ? 'window' : 'open', file),
        )
    }
    if (!fragment.childElementCount)
      fragment.append(node('p', 'empty', '没有匹配的结果'))
    list.replaceChildren(fragment)
    choose(0)
  }
  input.oninput = update
  input.onkeydown = (e) => {
    if (e.isComposing) return
    if (['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) e.preventDefault()
    if (e.key === 'ArrowDown') choose(cursor + 1)
    if (e.key === 'ArrowUp') choose(cursor - 1)
    if (e.key === 'Enter')
      list
        .querySelectorAll('button')
        [cursor]?.dispatchEvent(
          new MouseEvent('click', { ctrlKey: e.ctrlKey, metaKey: e.metaKey }),
        )
  }
  update()
  if (root) {
    const files = await call('list', { dir: root, recursive: true })
    if (!input.isConnected || !d.open) return
    for (const item of files) all.add(item.file)
    update()
  }
}
