import type { Text } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { settings, apply } from './ui'
import { node, modal, $ } from './shared'
import { type Counts, emptyCounts, measure } from './counting'
const modes = [
  ['words', '字数', '字'],
  ['chars', '字符（不含空白）', '字符'],
  ['spaces', '字符（含空格）', '字符'],
  ['paras', '段落', '段'],
  ['lines', '行数', '行'],
  ['minutes', '预计阅读时间（分钟）', '分钟'],
] as const
function format(counts: Counts, key: string) {
  const value =
    key === 'minutes'
      ? Math.ceil(counts.words / settings.readingSpeed)
      : counts[key]
  return value.toLocaleString()
}
export function counter(view: EditorView, worker: Pick<Worker, 'postMessage'>) {
  let stats = emptyCounts(),
    selection: Counts | undefined
  let lastDoc: Text | undefined,
    from = -1,
    to = -1,
    selectionId = 0,
    delay = 0
  let table: HTMLElement | undefined
  const counts = $('#counts')
  function display() {
    const mode = modes.find(([k]) => k === settings.unit) || modes[0]
    const text =
      (from === to
        ? ''
        : (selection ? format(selection, mode[0]) : '…') + ' / ') +
      format(stats, mode[0]) +
      ' ' +
      mode[2]
    if (counts.textContent !== text) counts.textContent = text
    if (!table?.isConnected || !table.closest('dialog[open]')) return
    table.replaceChildren()
    const row = node('div', 'counterHeader')
    row.append(
      node('span', '', '状态栏显示'),
      node('span', '', '选区'),
      node('span', '', '全文'),
    )
    table.append(row)
    for (const [key, label] of modes) {
      const b = node('button', 'counterRow')
      b.setAttribute('aria-pressed', String(key === mode[0]))
      b.dataset.unit = key
      b.append(
        node('span', '', label),
        node(
          'span',
          '',
          selection ? format(selection, key) : from === to ? '—' : '…',
        ),
        node('strong', '', format(stats, key)),
      )
      b.onclick = () => {
        settings.unit = key
        apply()
        display()
        table?.closest('dialog')?.close()
      }
      table.append(b)
    }
  }
  function cursor(revision: number, ready = false) {
    const s = view.state,
      sel = s.selection.main
    const title = '第 ' + s.doc.lineAt(sel.head).number + ' 行 · 字数统计'
    if (counts.title !== title) counts.title = title
    if (!ready && sel.empty && from === to && lastDoc) {
      lastDoc = s.doc
      from = to = sel.head
      return
    }
    if (lastDoc !== s.doc || from !== sel.from || to !== sel.to || ready) {
      lastDoc = s.doc
      from = sel.from
      to = sel.to
      clearTimeout(delay)
      selectionId++
      selection = undefined
      if (from !== to) {
        if (to - from <= 8192) selection = measure(s.doc.slice(from, to))
        else if (ready && from === 0 && to === s.doc.length) selection = stats
        else
          delay = window.setTimeout(
            () => worker.postMessage({ selectionId, revision, from, to }),
            70,
          )
      }
      display()
    }
  }
  return {
    cursor,
    reset() {
      stats = emptyCounts()
      selection = undefined
      lastDoc = undefined
    },
    set(data, revision: number) {
      if (data.selectionId) {
        if (selectionId === data.selectionId) {
          selection = data.result
          display()
        }
      } else {
        stats = data.totals
        cursor(revision, true)
      }
    },
    show() {
      const d = modal('字数统计')
      d.setAttribute('closedby', 'any')
      d.addEventListener('close', () => d.removeAttribute('closedby'), {
        once: true,
      })
      table = node('div', 'counterTable')
      d.append(
        table,
        node(
          'small',
          'readSpeed',
          '按每分钟 ' +
            settings.readingSpeed +
            ' 字估算，点击任意一行切换状态栏显示。',
        ),
      )
      display()
    },
    display,
  }
}
