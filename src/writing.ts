import { popup } from './files'
import { commit } from './formatting'
import { contentStart, indentItems } from './structure'
import { containing, fenceIndex } from './fences'
import {
  EditorSelection,
  type EditorState,
  type Range,
} from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import { insertNewlineAndIndent, isolateHistory } from '@codemirror/commands'
import { insertNewlineContinueMarkupCommand } from '@codemirror/lang-markdown'
import { languages } from '@codemirror/language-data'
import { ctx, call, node, notice, emit } from './shared'
import { settings, apply, icon } from './ui'
import { startTable } from './table'

const continueItem = insertNewlineContinueMarkupCommand({
  nonTightLists: false,
})
const codeNodes = ['FencedCode', 'CodeBlock', 'MathDisplay', 'FrontMatter']
const styled = [
  'StrongEmphasis',
  'Emphasis',
  'InlineCode',
  'Strikethrough',
  'Underlined',
  'Marked',
  'Link',
  'Image',
  'Formula',
  'Subscript',
  'Superscript',
  'Keyboard',
]
function scopeAt(state: EditorState, pos: number, names: string[]) {
  const tree = syntaxTree(state)
  for (const bias of [-1, 1] as const) {
    for (let n = tree.resolve(pos, bias); n; n = n.parent!) {
      if (names.includes(n.name)) return n
    }
  }
  return null
}

let words: Intl.Segmenter | undefined
function wordAt(state: EditorState, pos: number) {
  const line = state.doc.lineAt(pos)
  const fallback = state.wordAt(pos)
  if (
    ctx.source ||
    !fallback ||
    !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(
      state.sliceDoc(fallback.from, fallback.to),
    ) ||
    scopeAt(state, pos, [...codeNodes, 'InlineCode'])
  )
    return fallback
  words ??= new Intl.Segmenter('zh', { granularity: 'word' })
  const offset = Math.min(pos - line.from, line.length - 1)
  const parts = words.segment(line.text)
  const hit = parts.containing(offset)
  const part = hit?.isWordLike ? hit : parts.containing(offset - 1)
  if (!part?.isWordLike) return fallback
  return EditorSelection.range(
    line.from + part.index,
    line.from + part.index + part.segment.length,
  )
}
export function word(v: EditorView, remove = false) {
  const { state } = v,
    sel = state.selection.main
  const w = sel.empty ? wordAt(state, sel.head) : sel
  if (!w) return false
  if (remove)
    v.dispatch({
      changes: { from: w.from, to: w.to },
      userEvent: 'delete.selection',
      scrollIntoView: true,
    })
  else v.dispatch({ selection: w, scrollIntoView: true })
  return true
}
export function selectStyle(v: EditorView, remove = false) {
  const { state } = v,
    sel = state.selection.main
  let n = scopeAt(state, sel.head, styled)
  if (remove) {
    if (!sel.empty) commit(v, { from: sel.from, to: sel.to })
    else if (n) commit(v, { from: n.from, to: n.to })
    return true
  }
  if (n && n.from === sel.from && n.to === sel.to) {
    let parent = n.parent
    while (parent && !styled.includes(parent.name)) parent = parent.parent
    if (parent) n = parent
  }
  if (!n) return word(v)
  v.dispatch({
    selection: { anchor: n.from, head: n.to },
    scrollIntoView: true,
  })
  return true
}

let sentences: Intl.Segmenter | undefined
function sentence(state: EditorState, pos: number) {
  const l = state.doc.lineAt(pos)
  if (ctx.source || scopeAt(state, pos, [...codeNodes, 'Table'])) return l
  const start = l.from + contentStart(l.text)
  if (start >= l.to) return l
  // Treat delimited spans as atomic when splitting. Otherwise a question
  // mark in a link destination can leave half the Markdown behind.
  const text = state.sliceDoc(start, l.to)
  const parts: string[] = []
  let at = start
  syntaxTree(state).iterate({
    from: start,
    to: l.to,
    enter(n) {
      if (!styled.includes(n.name) && n.name !== 'Autolink') return
      const a = Math.max(n.from, start),
        b = Math.min(n.to, l.to)
      if (b > a) {
        parts.push(text.slice(at - start, a - start), 'x'.repeat(b - a))
        at = b
      }
      return false
    },
  })
  parts.push(text.slice(at - start))
  sentences ??= new Intl.Segmenter('zh', { granularity: 'sentence' })
  const part = sentences
    .segment(parts.join(''))
    .containing(Math.max(0, Math.min(pos - start, text.length - 1)))
  return part
    ? { from: start + part.index, to: start + part.index + part.segment.length }
    : l
}
export function selectSentence(v: EditorView) {
  const { state } = v
  const { from, to } = sentence(state, state.selection.main.head)
  v.dispatch({
    selection: { anchor: from, head: to },
    scrollIntoView: true,
    userEvent: 'select',
  })
  return true
}
export function deleteRange(v: EditorView, block = false) {
  const { state } = v,
    { doc } = state,
    sel = state.selection.main
  if (v.composing) return false
  if (!sel.empty) {
    commit(v, { from: sel.from, to: sel.to })
    return true
  }
  const l = doc.lineAt(sel.head)
  let from = l.from,
    to = l.to
  if (block && !ctx.source) {
    const code = codeBody(state, sel.head)
    const n = scopeAt(state, sel.head, [
      ...codeNodes,
      'Paragraph',
      'Table',
      'SetextHeading1',
      'SetextHeading2',
    ])
    if (code) {
      from = code.first.from
      to = code.end
    } else if (n) {
      from = doc.lineAt(n.from).from
      to = doc.lineAt(n.to).to
    }
  } else if (!block) {
    const span = sentence(state, sel.head)
    if (span.from !== from || span.to !== to) {
      commit(v, { from: span.from, to: span.to })
      return true
    }
    // Keep paired delimiters intact if the caret is on a fence.
    const scope = scopeAt(state, sel.head, [
      'FencedCode',
      'MathDisplay',
      'FrontMatter',
    ])
    if (
      !ctx.source &&
      scope &&
      (from === scope.from ||
        (to === scope.to &&
          /^(\s*(?:`{3,}|~{3,}|\$\$|\\\]|---|\.\.\.)\s*)$/.test(l.text)))
    )
      return true
  }
  const paragraph =
    !ctx.source &&
    from !== to &&
    (block || !scopeAt(state, sel.head, codeNodes))
  if (to < doc.length) {
    to++
    if (paragraph && to < doc.length && !doc.lineAt(to).length) to++
  } else if (from > 0) {
    from--
    if (paragraph && from > 0 && !doc.lineAt(from).length) from--
  }
  if (to > from) commit(v, { from, to })
  return true
}

function codeBody(state: EditorState, pos: number) {
  const hit = containing(
    state.field(fenceIndex).blocks,
    state.doc.lineAt(pos).from,
  )
  if (hit) {
    const first = state.doc.lineAt(hit.from)
    const end = state.doc.lineAt(hit.to).to
    const from = Math.min(first.to + 1, end)
    const to = hit.closed ? Math.max(from, hit.to - 1) : end
    return { from, to, first, close: hit.closed, end }
  }
  const n = scopeAt(state, pos, ['FencedCode'])
  if (!n) return null
  const { doc } = state,
    first = doc.lineAt(n.from),
    last = doc.lineAt(n.to)
  const close = n.getChildren('CodeMark').length >= 2
  const from = Math.min(first.to + 1, n.to),
    to = close ? Math.max(from, last.from - 1) : n.to
  return { from, to, first, close, end: n.to }
}
export function selectCode(v: EditorView) {
  if (ctx.source) return false
  const sel = v.state.selection.main
  const c = codeBody(v.state, sel.head)
  if (!c || c.to === c.from || (sel.from === c.from && sel.to === c.to))
    return false
  v.dispatch({
    selection: { anchor: c.from, head: c.to },
    scrollIntoView: true,
  })
  return true
}
export async function copyCode(
  v: EditorView,
  at = v.state.selection.main.head,
) {
  const c = codeBody(v.state, at)
  if (!c) return notice('请先将光标移入代码块')
  await call('clipboard', v.state.sliceDoc(c.from, c.to))
  notice('已复制代码')
}
let stopCodeJob: (() => void) | undefined
export function codeAction(
  view: EditorView,
  operation: 'indent' | 'comment',
  pos = view.state.selection.main.head,
  quiet = false,
) {
  const { doc, selection } = view.state,
    sel = selection.main
  const c = codeBody(view.state, pos)
  if (!c || !c.close || c.from >= c.to || view.composing) {
    if (!quiet) notice('请先将光标移入有结束标记的代码块')
    return false
  }
  const language = /^\s*(?:`{3,}|~{3,})\s*([^\s]+)/.exec(c.first.text)?.[1]
  if (!language) {
    if (!quiet) notice('请先在代码块右下角选择语言')
    return false
  }
  const inside =
    sel.from >= c.from && sel.to <= c.to && pos >= sel.from && pos <= sel.to
  if (!sel.empty && !inside && pos === sel.head) {
    if (!quiet) notice('请选择同一个代码块里的内容')
    return false
  }
  let from = inside ? sel.from : Math.min(c.to, Math.max(c.from, pos))
  let to = inside ? sel.to : from
  if (from === to && operation === 'indent') {
    from = c.from
    to = c.to
  }
  stopCodeJob?.()
  const worker = new Worker('./code-worker.js', { type: 'module' })
  const stop = () => {
    worker.terminate()
    clearTimeout(timer)
    stopCodeJob = undefined
  }
  const timer = window.setTimeout(() => {
    stop()
    notice('处理代码超时，未修改内容')
  }, 10000)
  stopCodeJob = stop
  worker.onerror = (e) => {
    e.preventDefault()
    stop()
    notice('无法加载代码工具')
  }
  worker.onmessage = ({ data }) => {
    stop()
    if (
      view.state.doc !== doc ||
      !view.state.selection.eq(selection) ||
      view.composing ||
      document.querySelector('dialog[open]')
    )
      return notice('文档或选区已改变，未应用代码操作')
    if (data.error) return notice(data.error)
    if (!data.edits.length) return notice('无需更改缩进')
    commit(
      view,
      data.edits.map(({ from, to, insert }) => ({
        from: c.from + from,
        to: c.from + to,
        insert,
      })),
    )
  }
  worker.postMessage({
    text: doc.sliceString(c.from, c.to),
    language,
    width: settings.tabSize,
    operation,
    from: from - c.from,
    to: to - c.from,
  })
  view.focus()
  return true
}
export function codeMenu(
  view: EditorView,
  pos: number,
  x: number,
  y: number,
  context = false,
) {
  const c = codeBody(view.state, pos)
  if (!c) return false
  const selection = view.state.selection.main
  const selected =
    !selection.empty &&
    selection.from >= c.from &&
    selection.to <= c.to &&
    pos >= selection.from &&
    pos <= selection.to
  if (context && !selected) view.dispatch({ selection: { anchor: pos } })
  const at = selected ? selection.head : pos
  popup(
    x,
    y,
    [
      ...(context
        ? ([
            ['剪切', () => emit('cut')],
            ['复制', () => emit('copy')],
            ['粘贴', () => emit('paste')],
            null,
          ] as Parameters<typeof popup>[2])
        : []),
      [
        '复制代码内容',
        () => {
          view.focus()
          return copyCode(view, pos)
        },
      ],
      [
        '选择整个代码块',
        () => {
          view.dispatch({
            selection: { anchor: c.from, head: c.to },
            scrollIntoView: true,
          })
          view.focus()
        },
      ],
      null,
      [
        selected ? '自动缩进选中代码' : '自动缩进整个代码块',
        () => codeAction(view, 'indent', at),
      ],
      [
        selected ? '切换选中代码的注释' : '切换行注释',
        () => codeAction(view, 'comment', at),
      ],
      null,
      [
        '显示代码块行号',
        () => {
          settings.codeNumbers = !settings.codeNumbers
          apply()
          view.requestMeasure()
          view.focus()
        },
        settings.codeNumbers,
      ],
      ['代码块自动换行', () => emit('codeWrap'), settings.codeWrap],
    ],
    view.contentDOM,
  )
  return true
}
export function leaveBlock(v: EditorView) {
  if (ctx.source || v.composing) return false
  const { state } = v,
    sel = state.selection.main
  const n = scopeAt(state, sel.head, [...codeNodes, 'Table'])
  if (!n) return false
  const end = codeBody(state, sel.head)?.end ?? n.to
  const gap = state.sliceDoc(end, end + 2)
  const extra = gap === '\n\n' ? '' : gap.startsWith('\n') ? '\n' : '\n\n'
  v.dispatch({
    changes: extra ? { from: end, insert: extra } : undefined,
    selection: {
      anchor:
        end + 2 + (extra ? 0 : contentStart(state.doc.lineAt(end + 2).text)),
    },
    scrollIntoView: true,
    userEvent: 'input',
  })
  return true
}

export function codeDefault(typed: boolean) {
  if (settings.codeApply === (typed ? '仅菜单和快捷键' : '仅手动输入围栏'))
    return ''
  const lang =
    settings.codeLanguage === '上次使用'
      ? localStorage.lastCodeLanguage
      : settings.codeLanguage
  return /^[\w.+#-]{1,80}$/.test(lang || '') ? lang : ''
}
function rememberLanguage(lang: string) {
  if (/^[\w.+#-]{1,80}$/.test(lang)) localStorage.lastCodeLanguage = lang
}
// Drop the suggestion as soon as the selection or document changes.
let suggested:
  { doc: EditorState['doc']; from: number; anchor: number } | undefined
export function cancelSuggestion() {
  suggested = undefined
}
export function removeSuggestion(view: EditorView) {
  const { doc, selection } = view.state
  if (
    !suggested ||
    suggested.doc !== doc ||
    view.composing ||
    ctx.source ||
    !selection.main.empty ||
    suggested.anchor !== selection.main.head
  )
    return false
  const from = suggested.from
  view.dispatch({
    changes: { from, to: suggested.anchor - 1 },
    annotations: isolateHistory.of('full'),
    userEvent: 'delete.backward',
  })
  return true
}
export function enter(v: EditorView) {
  if (v.composing) return false
  const { state } = v,
    {
      doc,
      selection: { main: s },
    } = state,
    l = doc.lineAt(s.head)
  const block = scopeAt(state, s.head, codeNodes)
  if (ctx.source) return block ? insertNewlineAndIndent(v) : continueItem(v)
  if (s.empty && s.head === l.to) {
    const m = /^(`{3,}|~{3,})([\w.+#-]*)$|^(\$\$)$|^(\\\[)$/.exec(l.text)
    if (m && block?.from === l.from && (m[4] ? settings.latexMath : true)) {
      const close = m[1] || (m[4] ? '\\]' : m[3])
      const exists =
        block.to > l.to && doc.lineAt(block.to).text.startsWith(close)
      const lang = m[1] && !m[2] ? codeDefault(true) : ''
      if (m[2]) rememberLanguage(m[2])
      const insert = '\n' + (exists ? '' : '\n' + close)
      v.dispatch({
        changes: { from: s.head, insert },
        selection: { anchor: s.head + 1 },
        userEvent: 'input',
        scrollIntoView: true,
      })
      if (lang) {
        const anchor = s.head + lang.length + 1
        v.dispatch({
          changes: { from: s.head, insert: lang },
          selection: { anchor },
          annotations: isolateHistory.of('full'),
          userEvent: 'input.complete',
          scrollIntoView: true,
        })
        suggested = { doc: v.state.doc, from: s.head, anchor }
      }
      return true
    }
    if (
      block &&
      block.to === s.head &&
      l.from !== block.from &&
      /^(\s*(?:`{3,}|~{3,}|\$\$|\\\]|---|\.\.\.)\s*)$/.test(l.text)
    )
      return leaveBlock(v)
    if (!block && /^\s*[-+*] \[[ xX]\]\s*$/.test(l.text)) {
      if (indentItems(v, true)) return true
      v.dispatch({
        changes: { from: l.from, to: l.to },
        userEvent: 'input',
        scrollIntoView: true,
      })
      return true
    }
    if (
      !block &&
      /^\|.+\|\s*$/.test(l.text) &&
      !scopeAt(state, s.head, ['Table'])
    )
      return startTable(v, l.from, l.text)
  }
  if (block) return insertNewlineAndIndent(v)
  if (continueItem(v)) return true
  if (scopeAt(state, s.head, ['Table'])) return false
  // A paragraph is one editing operation but two source line breaks.
  v.dispatch({
    ...state.replaceSelection('\n\n'),
    scrollIntoView: true,
    userEvent: 'input',
  })
  return true
}

// Treat an empty source line between paragraphs as a single cursor step.
// Code, front matter and consecutive empty paragraphs retain their own lines.
export const paragraphSteps = EditorView.atomicRanges.of((view) => {
  const { state } = view,
    { doc } = state
  const gap = Decoration.mark({ class: 'paragraph-break' }),
    ranges: Range<Decoration>[] = []
  for (const { from, to } of view.visibleRanges) {
    const start = doc.lineAt(from).number,
      end = doc.lineAt(to).number
    for (let i = Math.max(2, start); i <= Math.min(doc.lines - 1, end); i++) {
      const l = doc.line(i)
      if (
        l.length ||
        !doc.line(i - 1).length ||
        scopeAt(state, l.from, codeNodes)
      )
        continue
      ranges.push(gap.range(l.from - 1, l.from + 1))
    }
  }
  return Decoration.set(ranges, true)
})

export class FenceTools extends WidgetType {
  constructor(
    readonly from: number,
    readonly label: string,
  ) {
    super()
  }
  eq(other: FenceTools) {
    return this.from === other.from && this.label === other.label
  }
  toDOM(view: EditorView) {
    const group = node('span', 'fenceTools'),
      copy = node('button', '', '复制'),
      language = node('button', 'codeLanguage', this.label || '选择语言')
    group.onmousedown = (e) => e.preventDefault()
    copy.onclick = () => copyCode(view, this.from + 1).catch(notice)
    language.onclick = () => languagePicker(view, this.from, language)
    const tools = node('button', 'codeMenu')
    tools.title = '代码工具'
    tools.setAttribute('aria-label', '代码工具')
    tools.append(icon('more', 15))
    tools.onclick = () => {
      const rect = tools.getBoundingClientRect()
      const pos = view.state.selection.main.head
      codeMenu(
        view,
        codeBody(view.state, pos)?.first.from === this.from
          ? pos
          : this.from + 1,
        rect.left,
        rect.bottom + 3,
      )
    }
    group.append(copy, language, tools)
    return group
  }
}
const names = [
  ...new Set(
    languages
      .map((l) => l.alias[0] || l.name)
      .concat(['mermaid', 'text', 'c++', 'c#']),
  ),
].sort()
export function languagePicker(
  view: EditorView,
  from: number,
  anchor: HTMLElement,
) {
  const orig = view.state.doc.lineAt(from),
    match = /^(\s*(?:`{3,}|~{3,})\s*)(\S*)/.exec(orig.text)
  if (!match) return
  const panel = node('div', 'languagePicker'),
    input = document.createElement('input'),
    list = node('div', 'languageOptions')
  input.setAttribute('aria-label', '代码块语言')
  input.placeholder = '输入语言名称'
  panel.append(input, list)
  document.body.append(panel)
  const rect = anchor.getBoundingClientRect()
  panel.style.left = Math.max(4, rect.right - 196) + 'px'
  if (innerHeight - rect.bottom < 244)
    panel.style.bottom = innerHeight - rect.top + 3 + 'px'
  else panel.style.top = rect.bottom + 3 + 'px'
  let done = false,
    active = -1
  input.setAttribute('role', 'combobox')
  input.setAttribute('aria-expanded', 'true')
  input.setAttribute('aria-controls', 'codeLanguages')
  list.id = 'codeLanguages'
  list.setAttribute('role', 'listbox')
  function finish(value?: string) {
    if (done) return
    done = true
    panel.remove()
    if (
      value !== undefined &&
      value.trim().split(/\s/)[0] !== match![2] &&
      view.state.doc.lineAt(Math.min(from, view.state.doc.length)).text ===
        orig.text
    ) {
      rememberLanguage(value.trim().split(/\s/)[0])
      const a = orig.from + match![1].length
      view.dispatch({
        changes: {
          from: a,
          to: a + match![2].length,
          insert: value.trim().split(/\s/)[0],
        },
        userEvent: 'input',
      })
    }
  }
  function filter() {
    active = -1
    input.removeAttribute('aria-activedescendant')
    list.replaceChildren()
    for (const name of ['', ...names].filter((x) =>
      x.includes(input.value.toLowerCase()),
    )) {
      const b = node('button', '', name || '纯文本')
      b.id = 'language-' + list.childElementCount
      b.setAttribute('role', 'option')
      b.dataset.lang = name
      b.tabIndex = -1
      b.onmousedown = (e) => {
        e.preventDefault()
        finish(name)
        view.focus()
      }
      list.append(b)
    }
  }
  input.oninput = filter
  input.onblur = () => finish()
  input.onkeydown = (e) => {
    if (e.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const opts = list.querySelectorAll('button')
      if (!opts.length) return
      opts[active]?.removeAttribute('aria-selected')
      active =
        e.key === 'ArrowDown'
          ? (active + 1) % opts.length
          : active <= 0
            ? opts.length - 1
            : active - 1
      const item = opts[active]
      item.setAttribute('aria-selected', 'true')
      item.scrollIntoView({ block: 'nearest' })
      input.setAttribute('aria-activedescendant', item.id)
      return
    }
    if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault()
      const value =
        list.querySelector<HTMLElement>('[aria-selected=true]')?.dataset.lang ??
        input.value
      finish(e.key === 'Escape' ? undefined : value)
      view.focus()
    }
  }
  filter()
  input.value = match[2]
  input.focus()
  input.select()
}
// A hidden closing delimiter shares a screen position with the last
// visible character. End should leave the span, even with soft wrapping.
// CodeMirror normally computes Home and End against the wrapped editor.
// Within a horizontally scrolling fence the entire source line is visible
// to navigation, even if only its middle is currently on screen.
export function codeBoundary(v: EditorView, end: boolean, extend = false) {
  if (
    settings.codeWrap ||
    ctx.source ||
    v.composing ||
    v.state.selection.ranges.length !== 1
  )
    return false
  const sel = v.state.selection.main
  const c = codeBody(v.state, sel.head)
  if (!c || sel.head < c.from || sel.head > c.to) return false
  const l = v.state.doc.lineAt(sel.head)
  const head = end ? l.to : l.from
  v.dispatch({
    selection: { anchor: extend ? sel.anchor : head, head },
    scrollIntoView: true,
    userEvent: 'select',
  })
  return true
}
export function finishLine(v: EditorView, extend = false) {
  const { state } = v,
    sel = state.selection.main
  if (ctx.source || state.selection.ranges.length !== 1) return false
  const line = state.doc.lineAt(sel.head)
  if (codeBoundary(v, true, extend)) return true
  const visual = v.moveToLineBoundary(sel, true).head
  if (visual >= line.to || visual < line.from) return false
  const node = scopeAt(state, visual, [
    ...styled,
    'FootnoteReference',
    'Autolink',
  ])
  if (!node || node.to !== line.to) return false
  const next = v.coordsAtPos(visual, -1),
    end = v.coordsAtPos(line.to, -1)
  if (!next || !end || Math.abs(next.bottom - end.bottom) > 5) return false
  v.dispatch({
    selection: { anchor: extend ? sel.anchor : line.to, head: line.to },
    scrollIntoView: true,
    userEvent: 'select',
  })
  return true
}
