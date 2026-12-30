import { contentStart } from './structure'
import {
  showTooltip,
  WidgetType,
  type Tooltip,
  type EditorView,
} from '@codemirror/view'
import { StateField, StateEffect, EditorState } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { node, mac, ctx } from './shared'
import { settings, icon } from './ui'
import { prepareMath } from './numbering'

// A finished block at EOF has no trailing paragraph yet. Preserve the bytes
// when merely inspecting it and materialize the gap only when typing resumes.
const finish = StateEffect.define<number>()
export const closedBlock = StateField.define<number>({
  create: () => -1,
  update(prev, tr) {
    for (const e of tr.effects) if (e.is(finish)) return e.value
    return tr.docChanged ||
      (tr.selection &&
        (!tr.selection.main.empty || tr.selection.main.head !== prev))
      ? -1
      : prev
  },
})
export const resumeAfterBlock = EditorState.transactionFilter.of((tr) => {
  const at = tr.startState.field(closedBlock, false)
  if (
    at == null ||
    at < 0 ||
    !tr.docChanged ||
    !tr.isUserEvent('input') ||
    tr.newDoc.length <= at
  )
    return tr
  let append = true
  tr.changes.iterChangedRanges((from, to) => {
    if (from !== at || to !== at) append = false
  })
  if (!append || tr.newDoc.sliceString(at, at + 1) === '\n') return tr
  return [tr, { changes: { from: at, insert: '\n\n' }, sequential: true }]
})
function finishEditing(view: EditorView, el: HTMLElement) {
  const end = view.posAtDOM(el)
  const s = view.state
  const gap = s.sliceDoc(end, end + 2)
  let anchor = end + (gap === '\n\n' ? 2 : gap.startsWith('\n') ? 1 : 0)
  if (anchor > end) anchor += contentStart(s.doc.lineAt(anchor).text)
  view.dispatch({
    selection: { anchor },
    effects: finish.of(anchor === end ? end : -1),
    scrollIntoView: true,
    userEvent: 'select',
  })
  view.focus()
}

// Used by both the live parser and exported Markdown.
export function mathEnd(text: string, start: number) {
  if (
    !settings.inlineMath ||
    text[start] !== '$' ||
    text[start + 1] === '$' ||
    text[start - 1] === '$'
  )
    return -1
  const strict = !settings.legacyMath
  if (strict && /\s/.test(text[start + 1])) return -1
  for (let i = start + 1; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    if (ch === 10 || ch === 13) return -1
    if (ch === 92) {
      i++
      continue
    }
    if (ch !== 36) continue
    if (
      i === start + 1 ||
      (strict && (/\s/.test(text[i - 1]) || /\d/.test(text[i + 1])))
    )
      return -1
    return i
  }
  return -1
}
export function mathSource(raw: string) {
  // A ```math fence keeps its lines; $$ and \[ \] blocks drop two characters.
  if (/^(?:`{3,}|~{3,})/.test(raw))
    return raw.split('\n').slice(1, -1).join('\n')
  return raw.trim().slice(2, -2).trim()
}
// The TeX inside an inline formula, whichever delimiter it uses.
export function inlineMath(raw: string) {
  return raw.startsWith('\\(') ? raw.slice(2, -2) : raw.slice(1, -1)
}
// \( ... \) delimiters on one line, for LaTeX and GitHub-style writing.
export function bracketMathEnd(text: string, start: number) {
  if (!settings.latexMath || text[start] !== '\\' || text[start + 1] !== '(')
    return -1
  for (let i = start + 2; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    if (ch === 10 || ch === 13) return -1
    if (ch !== 92) continue
    if (text[i + 1] === ')') return i
    i++
  }
  return -1
}
const timers = new WeakMap<HTMLElement, number>()
function cancel(el: HTMLElement) {
  clearTimeout(timers.get(el))
  timers.delete(el)
}
function preview(
  view: EditorView,
  el: HTMLElement,
  raw: string,
  kind: 'math' | 'diagram' | 'inline',
  at?: number,
) {
  cancel(el)
  const diagram = kind === 'diagram'
  const source = diagram
    ? raw.split('\n').slice(1, -1).join('\n')
    : kind === 'math'
      ? prepareMath(mathSource(raw), ctx.math, at)
      : prepareMath(raw, ctx.math)
  const status = el.querySelector<HTMLElement>('.previewStatus')
  const output = el.querySelector<HTMLElement>('.previewOutput')!
  const message = (msg: string) => {
    if (status) status.textContent = msg
  }
  const name = diagram ? 'Mermaid' : 'LaTeX'
  message(name)
  output.classList.remove('invalid')
  if (!source.trim()) {
    output.replaceChildren(
      node(
        'span',
        'previewEmpty',
        diagram ? '输入图表代码后预览' : '输入公式后预览',
      ),
    )
    view.requestMeasure()
    return
  }
  const token = window.setTimeout(
    async () => {
      const valid = () => el.isConnected && timers.get(el) === token
      if (!valid()) return
      const stage = node('div')
      try {
        if (diagram) {
          const { diagram: render } = await import('./diagram')
          if (!valid()) return
          await render(stage, source)
          if (!stage.querySelector('svg')) throw Error('图表语法暂不完整')
        } else {
          const { default: k } = await import('katex')
          if (!valid()) return
          k.render(source, stage, {
            trust: false,
            maxExpand: 500,
            maxSize: 30,
            throwOnError: true,
            displayMode: kind === 'math',
          })
        }
        if (!valid()) return
        output.classList.remove('invalid')
        output.replaceChildren(...stage.childNodes)
        output.removeAttribute('title')
        message(name)
      } catch (e) {
        if (!valid()) return
        output.classList.add('invalid')
        output.title = String((e as Error).message).slice(0, 600)
        output.textContent = diagram ? '图表语法暂不完整' : '公式语法暂不完整'
        message(name)
      }
      view.requestMeasure()
    },
    diagram ? 280 : 65,
  )
  timers.set(el, token)
}

export class BlockPreview extends WidgetType {
  // The index is captured so a renumbering redraws an open preview.
  readonly index = ctx.math
  constructor(
    readonly kind: 'math' | 'diagram',
    readonly raw: string,
    readonly at?: number,
  ) {
    super()
  }
  eq(other: BlockPreview) {
    return (
      this.kind === other.kind &&
      this.raw === other.raw &&
      this.at === other.at &&
      (this.kind !== 'math' || this.index === other.index)
    )
  }
  updateDOM(el: HTMLElement, view: EditorView, old: this) {
    if (old.kind !== this.kind) return false
    preview(view, el, this.raw, this.kind, this.at)
    return true
  }
  toDOM(view: EditorView) {
    const el = node('div', 'livePreview ' + this.kind + 'Preview')
    const bar = node('div', 'previewBar')
    const done = node('button', 'finishBlock', '完成')
    done.title = '结束编辑  ' + (mac ? '⌘ ↵' : 'Ctrl+Enter')
    done.prepend(icon('yes', 14))
    done.onmousedown = (e) => e.preventDefault()
    done.onclick = () => finishEditing(view, el)
    bar.append(node('span', 'previewStatus'), done)
    el.append(node('div', 'previewOutput'), bar)
    preview(view, el, this.raw, this.kind, this.at)
    return el
  }
  destroy(el: HTMLElement) {
    cancel(el)
  }
}
function inline(s: EditorState) {
  if (!settings.mathPreview || !settings.inlineMath || !s.selection.main.empty)
    return
  const p = s.selection.main.head
  const n = syntaxTree(s).resolve(p, -1)
  if (n.name === 'Formula' && p > n.from && p < n.to && n.to - n.from < 8192)
    return { from: n.from, to: n.to, raw: inlineMath(s.sliceDoc(n.from, n.to)) }
}
function create(view: EditorView) {
  const dom = node('div', 'inlinePreview')
  dom.append(node('div', 'previewOutput'))
  let text = ''
  const update = () => {
    const hit = inline(view.state)
    if (hit && text !== hit.raw) {
      text = hit.raw
      preview(view, dom, text, 'inline')
    }
  }
  update()
  return {
    dom,
    update,
    destroy() {
      cancel(dom)
    },
    offset: { x: 0, y: 5 },
  }
}
function tooltip(s: EditorState): Tooltip | null {
  const n = inline(s)
  return n ? { pos: n.from, end: n.to, above: true, create } : null
}
export const mathTooltip = StateField.define<Tooltip | null>({
  create: tooltip,
  update(prev, tr) {
    if (
      !tr.selection &&
      !tr.docChanged &&
      !tr.effects.length &&
      syntaxTree(tr.startState) === syntaxTree(tr.state)
    )
      return prev
    return tooltip(tr.state)
  },
  provide: (f) => showTooltip.from(f),
})
