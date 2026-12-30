import { ctx, emit, notice, node } from './shared'
import { mapped } from './navigation'
import { definition, noteBody } from './notes'
import { renderCell } from './grid'
import type { ChangeDesc } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import type { MarkdownConfig } from '@lezer/markdown'

export const footnoteSyntax: MarkdownConfig = {
  defineNodes: [
    { name: 'FootnoteDefinition', block: true },
    'FootnoteMark',
    'FootnoteReference',
  ],
  parseBlock: [
    {
      name: 'FootnoteDefinition',
      before: 'LinkReference',
      parse(cx, line) {
        const m = definition.exec(line.text)
        if (!m) return false
        const from = cx.lineStart,
          body = from + m[0].length
        const parts = [
          cx.elt('FootnoteMark', from, body),
          ...cx.parser.parseInline(line.text.slice(m[0].length), body),
        ]
        cx.nextLine()
        cx.addElement(
          cx.elt('FootnoteDefinition', from, cx.prevLineEnd(), parts),
        )
        return true
      },
    },
  ],
  parseInline: [
    {
      name: 'FootnoteReference',
      before: 'Link',
      parse(cx, ch, pos) {
        if (ch !== 91 || cx.char(pos + 1) !== 94) return -1
        const match = /^\[\^([^\s\]]+)\]/.exec(
          cx.slice(pos, Math.min(cx.end, pos + 1000)),
        )
        if (!match) return -1
        return cx.addElement(
          cx.elt('FootnoteReference', pos, pos + match[0].length),
        )
      },
    },
  ],
}

let tip: HTMLElement | undefined
let timeout = 0,
  closeTimer = 0
const returns = new Map<string, number>()
export function clearTips() {
  clearTimeout(timeout)
  clearTimeout(closeTimer)
  tip?.remove()
  tip = undefined
}
export function resetNotes() {
  clearTips()
  returns.clear()
}
export function mapReferences(changes: ChangeDesc) {
  for (const [key, pos] of returns) returns.set(key, changes.mapPos(pos, 1))
}
function locate(view: EditorView, key: string) {
  const doc = view.state.doc
  const entry = ctx.notes.get(key)
  if (entry) {
    const pos = mapped(entry.from)
    const line = doc.lineAt(pos)
    if (definition.exec(line.text)?.[1] === key) return line.from
  }
  // The user can click before the worker has indexed the latest edit.
  let offset = 0,
    fence = ''
  for (const line of doc.iterLines()) {
    const m = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)
    if (m) {
      if (!fence) fence = m[1]
      else if (m[1].startsWith(fence) && !line.slice(m[0].length).trim())
        fence = ''
    }
    if (!fence && definition.exec(line)?.[1] === key) return offset
    offset += line.length + 1
  }
  return -1
}
export function visit(view: EditorView, key: string, from?: number) {
  const doc = view.state.doc
  const pos = locate(view, key)
  if (pos < 0) return notice('未找到脚注 ' + key)
  const line = doc.lineAt(pos)
  const m = definition.exec(line.text)
  if (!m || m[1] !== key) return notice('脚注已改变，请重新定位')
  if (from != null) returns.set(key, from)
  clearTips()
  emit('jump', line.from + m[0].length)
}
function goBack(view: EditorView, key: string) {
  const marker = '[^' + key + ']'
  const doc = view.state.doc
  const last = returns.get(key)
  if (last != null && doc.sliceString(last, last + marker.length) === marker) {
    emit('jump', last + marker.length)
    return
  }
  let pos: number | undefined
  syntaxTree(view.state).iterate({
    enter(n) {
      if (
        pos === undefined &&
        n.name === 'FootnoteReference' &&
        doc.sliceString(n.from, n.to) === marker
      )
        pos = n.to
    },
  })
  if (pos == null) {
    let offset = 0,
      open = ''
    for (const line of doc.iterLines()) {
      const m = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)
      if (m) {
        if (!open) open = m[1]
        else if (m[1].startsWith(open) && !line.slice(m[0].length).trim())
          open = ''
      }
      if (!open && !definition.test(line) && line.includes(marker)) {
        pos = offset + line.indexOf(marker) + marker.length
        break
      }
      offset += line.length + 1
    }
  }
  if (pos == null) return notice('未找到正文引用')
  emit('jump', pos)
}
function preview(view: EditorView, el: HTMLElement) {
  clearTips()
  if (!el.isConnected) return
  const key = el.dataset.note!
  const entry = ctx.notes.get(key)
  const pos = entry ? mapped(entry.from) : -1
  const line = pos >= 0 ? view.state.doc.lineAt(pos) : null
  const m = line && definition.exec(line.text)
  const note =
    m && m[1] === key ? noteBody(view.state.doc, line!.from, m[0]) : null
  const panel = (tip = node('div', 'notePreview'))
  const title = node('div', 'noteHead', '脚注 ' + key)
  const body = node('div', 'noteBody')
  if (note) renderCell(body, note.content || '（空脚注）')
  else body.textContent = '尚未添加脚注内容'
  const go = node('button', '', note ? '转到脚注' : '补充脚注')
  go.onmousedown = (e) => e.preventDefault()
  go.onclick = () => {
    clearTips()
    if (note || locate(view, key) >= 0) visit(view, key, view.posAtDOM(el) - 2)
    else {
      returns.set(key, view.posAtDOM(el) - 2)
      const p = view.state.doc.length,
        insert = '\n\n[^' + key + ']: '
      view.dispatch({
        changes: { from: p, insert },
        selection: { anchor: p + insert.length },
        scrollIntoView: true,
        userEvent: 'input.footnote',
      })
      view.focus()
    }
  }
  title.append(go)
  panel.append(title, body)
  panel.onmouseenter = () => clearTimeout(closeTimer)
  panel.onmouseleave = () => clearTips()
  document.body.append(panel)
  const r = el.getBoundingClientRect()
  panel.style.left =
    Math.max(8, Math.min(r.left - 10, innerWidth - panel.offsetWidth - 8)) +
    'px'
  panel.style.top =
    (r.top > panel.offsetHeight + 46
      ? r.top - panel.offsetHeight - 5
      : r.bottom + 5) + 'px'
}
export const noteEvents = EditorView.domEventHandlers({
  mouseover(e, v) {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-note]')
    if (el && !el.contains(e.relatedTarget as Node)) {
      clearTips()
      timeout = window.setTimeout(() => preview(v, el), 260)
    }
    return false
  },
  mouseout(e) {
    if ((e.target as HTMLElement).closest('[data-note]')) {
      clearTimeout(timeout)
      closeTimer = window.setTimeout(clearTips, 240)
    }
    return false
  },
  keydown() {
    clearTips()
    return false
  },
  scroll() {
    clearTips()
    return false
  },
  mousedown(e, v) {
    clearTips()
    const back = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-note-back]',
    )
    if (back) {
      goBack(v, back.dataset.noteBack!)
      return true
    }
    const ref = (e.target as HTMLElement).closest<HTMLElement>('[data-note]')
    if (ref && (e.metaKey || e.ctrlKey)) {
      visit(v, ref.dataset.note!, v.posAtDOM(ref) - 2)
      return true
    }
    return false
  },
})
