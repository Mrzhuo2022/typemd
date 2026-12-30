import { markdownPairs, erasePair } from './pairing'
import { smartInput } from './punctuation'
import {
  paragraphStyle,
  indentItems,
  contentStart,
  taskToggle,
  home,
  backAtMarker,
} from './structure'
import { toggleStyle, clearFormatting } from './formatting'
import { freshLabel } from './notes'
import { footnoteSyntax } from './footnotes'
import { slugger } from './headings'
import { find, highlights } from './find'
import { clipboardEvents, plainText } from './clipboard'
import {
  enter,
  codeDefault,
  removeSuggestion,
  cancelSuggestion,
  finishLine,
  codeBoundary,
  selectCode,
  selectSentence,
  deleteRange,
  copyCode,
  codeAction,
  selectStyle,
  leaveBlock,
  paragraphSteps,
  word,
} from './writing'
import { moveLines } from './move'
import { settings } from './ui'
import { pageMarker } from './pagebreak'
import { bounded } from './windowed'
import { EditorState, Compartment, Text } from '@codemirror/state'
import {
  EditorView,
  keymap,
  lineNumbers,
  dropCursor,
  highlightActiveLine,
} from '@codemirror/view'
import {
  defaultKeymap,
  undo,
  redo,
  history,
  historyKeymap,
  indentMore,
  indentLess,
  insertNewline,
  insertTab,
  selectAll,
} from '@codemirror/commands'
import { gotoLine } from '@codemirror/search'
import {
  markdown,
  markdownLanguage,
  deleteMarkupBackward,
} from '@codemirror/lang-markdown'
import { languages } from '@codemirror/language-data'
import {
  HighlightStyle,
  indentUnit,
  syntaxHighlighting,
  syntaxTree,
  foldGutter,
  foldKeymap,
  bracketMatching,
} from '@codemirror/language'
import { tags as t } from '@lezer/highlight'
import emojis from 'markdown-it-emoji/lib/data/full.mjs'
import {
  closeBrackets,
  closeBracketsKeymap,
  autocompletion,
  acceptCompletion,
  completionStatus,
} from '@codemirror/autocomplete'
import { custom, live, repaint, codeTheme } from './live'
import { editTable } from './table'
import { $, call, ctx, emit, notice } from './shared'
const mode = new Compartment()
const parser = new Compartment()
function language() {
  return bounded(
    markdown({
      base: markdownLanguage,
      codeLanguages: languages,
      extensions: [footnoteSyntax, custom],
      addKeymap: false,
    }),
  )
}
export function reparse() {
  view.dispatch({ effects: [parser.reconfigure(language()), repaint()] })
}
const typing = new Compartment()
function typingOptions() {
  return [
    EditorState.tabSize.of(settings.tabSize),
    indentUnit.of(' '.repeat(settings.tabSize)),
    settings.brackets ? closeBrackets() : [],
  ]
}
export function applyTyping() {
  view.dispatch({ effects: typing.reconfigure(typingOptions()) })
}

const markdownColors = HighlightStyle.define([
  { tag: [t.heading, t.strong], fontWeight: 'bold' },
  { tag: t.heading, color: 'var(--strong)' },
  { tag: t.emphasis, fontStyle: 'italic' },
  {
    tag: [t.processingInstruction, t.meta, t.punctuation],
    color: 'var(--muted)',
  },
  { tag: [t.url, t.link, t.labelName], color: 'var(--blue)' },
  { tag: t.monospace, color: 'var(--green)' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
])
function extension() {
  return ctx.source
    ? [
        lineNumbers(),
        foldGutter(),
        highlightActiveLine(),
        syntaxHighlighting(codeTheme),
        syntaxHighlighting(markdownColors),
        bracketMatching(),
      ]
    : [
        live,
        paragraphSteps,
        EditorView.contentAttributes.of({ spellcheck: String(!!ctx.spelling) }),
      ]
}
const phrases = {
  Find: '查找',
  Replace: '替换',
  next: '下一个',
  previous: '上一个',
  all: '全选',
  'match case': '区分大小写',
  regexp: '正则',
  'by word': '全词',
  replace: '替换',
  'replace all': '全部替换',
  close: '关闭',
  'Go to line': '跳转至行',
  go: '前往',
}
export function state(text: string, pos = 0) {
  cancelSuggestion()
  const doc = Text.of(text.split(/\r\n?|\n/))
  return EditorState.create({
    doc,
    selection: { anchor: Math.min(pos, doc.length) },
    extensions: [
      EditorView.lineWrapping,
      history(),
      dropCursor(),
      EditorState.phrases.of(phrases),
      EditorView.contentAttributes.of({
        'aria-label': 'Markdown 编辑区',
      }),
      highlights,
      parser.of(language()),
      mode.of(extension()),
      smartInput,
      markdownPairs,
      typing.of(typingOptions()),
      autocompletion({
        activateOnTypingDelay: 130,
        override: [
          (cx) => {
            const m = cx.matchBefore(/\]\(#[^)\n]*$|\[\^[^\]\s]*$/)
            if (!m || ctx.source) return null
            for (
              let n = syntaxTree(cx.state).resolve(cx.pos, -1);
              n;
              n = n.parent!
            )
              if (
                [
                  'FencedCode',
                  'CodeBlock',
                  'InlineCode',
                  'FrontMatter',
                ].includes(n.name)
              )
                return null
            if (m.text.startsWith('[^')) {
              const close =
                cx.state.sliceDoc(cx.pos, cx.pos + 1) === ']' ? '' : ']'
              return {
                from: m.from + 2,
                options: Array.from(ctx.notes, ([label, n]) => ({
                  label,
                  detail: n.content.slice(0, 40),
                  apply: label + close,
                })),
              }
            }
            const slug = slugger()
            const close =
              cx.state.sliceDoc(cx.pos, cx.pos + 1) === ')' ? '' : ')'
            return {
              from: m.from + 3,
              options: ctx.headings.map((h) => {
                const label = slug(h.title)
                return { label, detail: 'H' + h.depth, apply: label + close }
              }),
            }
          },
          (cx) => {
            const m = cx.matchBefore(/:[\w+-]{2,}$/)
            if (
              !m ||
              ctx.source ||
              syntaxTree(cx.state).resolveInner(cx.pos, -1).name === 'CodeText'
            )
              return null
            return {
              from: m.from + 1,
              options: Object.keys(emojis).map((label) => ({
                label,
                detail: emojis[label],
                apply: label + ':',
              })),
              validFor: /^[\w+-]*$/,
            }
          },
        ],
      }),
      keymap.of([
        {
          key: 'Home',
          mac: 'Meta-ArrowLeft',
          run: (v) => codeBoundary(v, false) || home(v),
          shift: (v) => codeBoundary(v, false, true) || home(v, true),
        },
        {
          key: 'End',
          mac: 'Meta-ArrowRight',
          run: (v) => finishLine(v),
          shift: (v) => finishLine(v, true),
        },
        { key: 'Mod-a', run: selectCode },
        { key: 'Mod-Enter', run: (v) => taskToggle(v) || leaveBlock(v) },
        {
          key: 'Enter',
          run: (v) =>
            (completionStatus(v.state) === 'active' && acceptCompletion(v)) ||
            enter(v),
        },
        { key: 'Shift-Enter', run: insertNewline },
        {
          key: 'Backspace',
          run: (v) =>
            removeSuggestion(v) ||
            erasePair(v) ||
            backAtMarker(v) ||
            deleteMarkupBackward(v),
        },
        {
          key: 'Tab',
          run: (v) =>
            indentItems(v)
              ? true
              : !v.state.selection.main.empty ||
                  /^\s*(?:[-*+] |\d+\. )/.test(
                    v.state.doc.lineAt(v.state.selection.main.head).text,
                  )
                ? indentMore(v)
                : insertTab(v),
        },
        {
          key: 'Shift-Tab',
          run: (v) =>
            (settings.codeIndentOnShiftTab &&
              !ctx.source &&
              codeAction(v, 'indent', v.state.selection.main.head, true)) ||
            indentItems(v, true) ||
            indentLess(v),
        },
        ...closeBracketsKeymap,
        ...historyKeymap,
        {
          key: 'Escape',
          run: (v) => {
            if (!$('.findBar')) return false
            find(v, 'close')
            return true
          },
        },
        ...foldKeymap,
        ...defaultKeymap,
      ]),
      EditorView.updateListener.of((u) => {
        if (u.docChanged || u.selectionSet) cancelSuggestion()
        if (u.docChanged) emit('changed', u)
        if (u.selectionSet || u.docChanged) emit('cursor')
      }),
      EditorState.transactionExtender.of((tr) => {
        if (
          !ctx.typewriter ||
          tr.isUserEvent('input.type.compose') ||
          (!tr.docChanged && (!tr.selection || !settings.alwaysCenter))
        )
          return null
        if (!tr.newSelection.main.empty) return null
        return {
          effects: EditorView.scrollIntoView(tr.newSelection.main.head, {
            y: 'center',
          }),
        }
      }),
      EditorView.domEventHandlers({
        compositionend() {
          if (ctx.typewriter)
            requestAnimationFrame(() => {
              if (ctx.typewriter) center()
            })
        },
      }),
      clipboardEvents,
    ],
  })
}
export const view = new EditorView({ parent: $('#editor'), state: state('') })
export function center() {
  view.dispatch({
    effects: EditorView.scrollIntoView(view.state.selection.main.head, {
      y: 'center',
    }),
  })
}
export function setSpelling(code: string) {
  ctx.spelling = code
  $('#statusLeft [data-action="spellcheck"]').setAttribute(
    'aria-pressed',
    String(!!code),
  )
  view.dispatch({ effects: mode.reconfigure(extension()) })
}
export function source() {
  ctx.source = !ctx.source
  $('#editor').classList.toggle('source', ctx.source)
  view.dispatch({
    effects: mode.reconfigure(extension()),
    scrollIntoView: true,
  })
  view.focus()
}
export function jump(pos: number) {
  let anchor = Math.min(view.state.doc.length, pos)
  const line = view.state.doc.lineAt(anchor)
  if (anchor === line.from && !ctx.source)
    anchor += line.text.match(/^#{1,6} +/)?.[0].length || 0
  view.dispatch({
    selection: { anchor },
    effects: EditorView.scrollIntoView(anchor, { y: 'start', yMargin: 36 }),
  })
  view.focus()
}
export function insert(
  text: string,
  from = view.state.selection.main.from,
  to = view.state.selection.main.to,
  anchor = from + text.length,
  head = anchor,
) {
  view.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor, head },
    scrollIntoView: true,
    userEvent: 'input',
  })
  view.focus()
}
const inline = {
  link: ['[', '](https://)'],
  image: ['![', '](图片路径)'],
}
const blocks = {
  fence: ['```\n', '\n```'],
  formula: ['$$\n', '\n$$'],
  rule: ['---', ''],
  toc: ['[TOC]', ''],
  diagram: ['```mermaid\n', '\n```'],
}
export async function format(cmd: string) {
  const { state: s } = view,
    { from, to, empty } = s.selection.main
  const text = s.sliceDoc(from, to),
    l = s.doc.lineAt(from)
  if (cmd === 'copyCode') return copyCode(view)
  if (cmd === 'indentCode' || cmd === 'commentCode') {
    codeAction(view, cmd === 'indentCode' ? 'indent' : 'comment')
    return
  }
  if (cmd === 'pageBreak') {
    const at = from <= l.from + contentStart(l.text) ? l.from : from
    const before = s.sliceDoc(Math.max(0, at - 2), at)
    const prefix =
      !at || before.endsWith('\n\n')
        ? ''
        : before.endsWith('\n')
          ? '\n'
          : '\n\n'
    const after = s.sliceDoc(at, Math.min(at + 2, s.doc.length))
    const suffix = after.startsWith('\n\n')
      ? ''
      : after.startsWith('\n')
        ? '\n'
        : '\n\n'
    insert(
      prefix + pageMarker + suffix,
      at,
      at,
      from +
        prefix.length +
        pageMarker.length +
        (from === at ? 2 : suffix.length),
    )
    return
  }
  if (['find', 'replace', 'next', 'prev'].includes(cmd)) return find(view, cmd)
  if (cmd === 'toggleTask') {
    taskToggle(view)
    view.focus()
    return
  }
  if (
    (cmd === 'indent' || cmd === 'outdent') &&
    indentItems(view, cmd === 'outdent')
  ) {
    view.focus()
    return
  }
  const actions = {
    undo,
    redo,
    indent: indentMore,
    outdent: indentLess,
    selectAll,
    selectLine: selectSentence,
    deleteLine: deleteRange,
    deleteBlock: (v: EditorView) => deleteRange(v, true),
    deleteStyle: (v: EditorView) => selectStyle(v, true),
    selectWord: word,
    deleteWord: (v: EditorView) => word(v, true),
    selectStyle,
    center,
    goto: gotoLine,
    moveLineUp: (v: EditorView) => moveLines(v, false),
    moveLineDown: (v: EditorView) => moveLines(v, true),
  }
  if (Object.hasOwn(actions, cmd)) {
    view.focus()
    actions[cmd](view)
    return
  }
  if (['cut', 'copy', 'paste', 'pasteAndMatchStyle'].includes(cmd)) {
    view.focus()
    await call('edit', cmd)
    return
  }
  if (cmd === 'copyMD') {
    await call('clipboard', text || s.doc.toString())
    return
  }
  if (cmd === 'copyPlain') {
    await call('clipboard', empty ? plainText(s) : plainText(s, from, to))
    notice('已复制纯文本')
    return
  }
  if (toggleStyle(view, cmd)) return
  if (Object.hasOwn(inline, cmd)) {
    const [a, b = a] = inline[cmd]
    if (
      from >= a.length &&
      s.sliceDoc(from - a.length, from) === a &&
      s.sliceDoc(to, to + b.length) === b
    ) {
      insert(
        text,
        from - a.length,
        to + b.length,
        from - a.length,
        to - a.length,
      )
    } else if (
      text.startsWith(a) &&
      text.endsWith(b) &&
      text.length >= a.length + b.length
    )
      insert(text.slice(a.length, -b.length), from, to)
    else if (cmd === 'link' && !empty)
      insert(a + text + b, from, to, to + 3, to + a.length + b.length - 1)
    else insert(a + text + b, from, to, from + a.length, to + a.length)
    return
  }
  if (cmd === 'footnote') {
    const label = freshLabel(s.doc)
    const tail = '\n\n[^' + label + ']: '
    const ref = '[^' + label + ']'
    if (to === s.doc.length) insert(ref + tail, to, to)
    else
      view.dispatch({
        changes: [
          { from: to, insert: ref },
          { from: s.doc.length, insert: tail },
        ],
        selection: { anchor: s.doc.length + ref.length + tail.length },
        scrollIntoView: true,
      })
    view.focus()
    return
  }
  if (cmd === 'frontmatter') {
    if (!s.sliceDoc(0, 4).startsWith('---\n'))
      insert(
        '---\ntitle: \ndate: ' +
          new Date().toLocaleDateString('sv-SE') +
          '\n---\n\n',
        0,
        0,
        11,
      )
    else jump(4)
    return
  }
  if (cmd === 'table') {
    const t =
      '| 列一 | 列二 | 列三 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |'
    const start = from === l.from ? '' : '\n',
      end = to === s.doc.lineAt(to).to ? '' : '\n'
    editTable(view, from, to, t, 0, 0, start, end, true)
    return
  }
  if (Object.hasOwn(blocks, cmd)) {
    const [start, b] = blocks[cmd],
      a = cmd === 'fence' ? start.trimEnd() + codeDefault(false) + '\n' : start,
      prefix = from === l.from ? '' : '\n',
      inner = cmd === 'diagram' && !text ? 'flowchart LR\n  A --> B' : text
    const str = prefix + a + inner + b + '\n'
    insert(str, from, to, from + (b ? prefix.length + a.length : str.length))
    return
  }
  if (cmd === 'clear') return clearFormatting(view)
  paragraphStyle(view, cmd)
}
export { repaint }
