import {
  EditorView,
  ViewPlugin,
  Decoration,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import { StateEffect, type Range } from '@codemirror/state'
import { node, $, notice } from './shared'
import { createElement, ChevronUp, ChevronDown, ChevronRight, X } from 'lucide'

export function searchOptions(parent: HTMLElement, update: () => void) {
  const options = { caseSensitive: false, whole: false, regex: false }
  for (const [key, label, caption] of [
    ['caseSensitive', '区分大小写', 'Aa'],
    ['whole', '全词匹配', 'ab'],
    ['regex', '正则表达式', '.*'],
  ] as const) {
    const b = node('button', 'option ' + key, caption)
    b.title = label
    b.setAttribute('aria-label', label)
    b.setAttribute('aria-pressed', 'false')
    b.onclick = () => {
      options[key] = !options[key]
      b.setAttribute('aria-pressed', String(options[key]))
      update()
    }
    parent.append(b)
  }
  return options
}
const refresh = StateEffect.define<null>()
let matches = new Uint32Array(0),
  index = -1
function lower(pos: number) {
  let a = 0,
    b = matches.length / 2
  while (a < b) {
    const m = (a + b) >>> 1
    if (matches[m * 2] < pos) a = m + 1
    else b = m
  }
  return a
}
function decorate(view: EditorView) {
  if (!matches.length) return Decoration.none
  const ranges: Range<Decoration>[] = []
  for (const { from, to } of view.visibleRanges) {
    for (
      let i = Math.max(0, lower(from) - 1);
      i < matches.length / 2 && matches[i * 2] <= to;
      i++
    ) {
      const a = Math.max(from, matches[i * 2]),
        b = Math.min(to, matches[i * 2 + 1])
      if (b > a)
        ranges.push(
          Decoration.mark({
            class: i === index ? 'hit activeHit' : 'hit',
          }).range(a, b),
        )
    }
  }
  return Decoration.set(ranges, true)
}
export const highlights = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet = Decoration.none
    update(u: ViewUpdate) {
      if (u.docChanged) {
        this.decorations = Decoration.none
        if (bar.isConnected) queueMicrotask(() => schedule(false))
      } else if (
        u.viewportChanged ||
        u.transactions.some((tr) => tr.effects.some((e) => e.is(refresh)))
      )
        this.decorations = decorate(u.view)
    }
  },
  { decorations: (v) => v.decorations },
)
const bar = node('div', 'findBar cm-search')
const first = node('div', 'findRow'),
  second = node('div', 'findRow')
const field = (name: string, label: string, group: HTMLElement) => {
  const input = document.createElement('input')
  input.type = 'text'
  input.name = name
  input.placeholder = label
  input.setAttribute('aria-label', label)
  input.spellcheck = false
  group.append(input)
  return input
}
function button(
  group: HTMLElement,
  title: string,
  fn: () => void,
  icon?: typeof X,
) {
  const el = node('button', '', icon ? '' : title) as HTMLButtonElement
  el.title = title
  el.setAttribute('aria-label', title)
  if (icon) el.append(createElement(icon, { width: 16, height: 16 }))
  el.onclick = fn
  group.append(el)
  return el
}
let view: EditorView,
  worker: Worker | undefined,
  timer = 0,
  expiry = 0
let origin = 0,
  serial = 0,
  step = 0,
  afterReplace = false
const toggle = button(
  first,
  '显示或隐藏替换',
  () => expand(!!second.hidden),
  ChevronRight,
)
const term = field('search', '查找', first)
const total = node('output', 'findCount')
total.setAttribute('aria-live', 'polite')
first.append(total)
const options = searchOptions(first, () => {
  schedule(true)
  term.focus()
})
const prev = button(first, '上一个', () => navigate(-1), ChevronUp)
const next = button(first, '下一个', () => navigate(1), ChevronDown)
button(first, '关闭', close, X)
const replacement = field('replace', '替换为', second)
const one = button(second, '替换', () => replace(false))
const all = button(second, '全部替换', () => replace(true))
bar.append(first, second)
bar.setAttribute('role', 'search')
function expand(shown: boolean) {
  second.hidden = !shown
  toggle.setAttribute('aria-expanded', String(shown))
  toggle.classList.toggle('expanded', shown)
}
function count(label?: string) {
  total.textContent = label ?? index + 1 + ' / ' + matches.length / 2
  total.title = total.textContent
  prev.disabled = next.disabled = all.disabled = one.disabled = !matches.length
}
function cancel() {
  serial++
  clearTimeout(timer)
  clearTimeout(expiry)
  worker?.terminate()
  worker = undefined
}
function close() {
  cancel()
  matches = new Uint32Array(0)
  index = -1
  step = 0
  afterReplace = false
  bar.remove()
  view.dispatch({ effects: refresh.of(null) })
  view.focus()
}
function failure(msg: string) {
  cancel()
  term.setAttribute('aria-invalid', 'true')
  count('无效')
  total.title = msg
  notice(msg)
}
function perform(operation: 'one' | 'all' | 'find', auto = false) {
  if (!term.value || !bar.isConnected) return
  const doc = view.state.doc,
    sel = view.state.selection.main
  const id = ++serial
  worker = new Worker('./find-worker.js', { type: 'module' })
  expiry = window.setTimeout(
    () => failure('搜索超过 3 秒，已停止。请简化查找条件。'),
    3000,
  )
  worker.onerror = (e) => {
    if (id === serial) failure(e.message || '搜索进程无法启动')
  }
  worker.onmessage = ({ data }) => {
    if (id !== serial) return
    cancel()
    if (view.state.doc !== doc) return
    if (data.error) return failure(data.error)
    if (operation !== 'find') {
      if (!data.count) return schedule(false)
      if (operation === 'one' && !view.state.selection.main.eq(sel))
        return schedule(false)
      const p =
        operation === 'one'
          ? data.from + data.insert.replace(/\r\n?/g, '\n').length
          : data.first
      const zero = operation === 'one' && data.from === data.to
      origin = p + (zero ? 1 : 0)
      afterReplace = operation === 'one'
      if (data.insert === doc.sliceString(data.from, data.to)) {
        schedule(false)
      } else {
        view.dispatch({
          changes: { from: data.from, to: data.to, insert: data.insert },
          selection: { anchor: p },
          userEvent: 'input.replace',
          scrollIntoView: true,
        })
      }
      if (operation === 'all') notice('已替换 ' + data.count + ' 处')
      return
    }
    matches = data.ranges
    if (!matches.length) {
      count('无结果')
      afterReplace = false
      step = 0
      return
    }
    const requested = step
    step = 0
    const choose = auto || afterReplace || requested !== 0
    const start = auto || afterReplace ? origin : view.state.selection.main.from
    afterReplace = false
    const at = lower(start)
    index =
      (at + (requested < 0 ? -1 : 0) + matches.length / 2) %
      (matches.length / 2)
    count()
    if (choose) select()
    else view.dispatch({ effects: refresh.of(null) })
  }
  worker.postMessage({
    source: doc.toString(),
    query: term.value,
    options,
    operation,
    replacement: replacement.value,
    selection: { from: sel.from, to: sel.to },
  })
}
function schedule(auto: boolean) {
  if (!bar.isConnected) return
  cancel()
  term.removeAttribute('aria-invalid')
  if (matches.length) {
    matches = new Uint32Array(0)
    view.dispatch({ effects: refresh.of(null) })
  }
  index = -1
  count(term.value ? '…' : '')
  if (term.value)
    timer = window.setTimeout(() => perform('find', auto), auto ? 65 : 95)
}
function select() {
  const from = matches[2 * index],
    to = matches[2 * index + 1]
  count()
  view.dispatch({
    selection: { anchor: from, head: to },
    effects: [
      refresh.of(null),
      EditorView.scrollIntoView(from, { y: 'center' }),
    ],
  })
}
function selected() {
  const { from, to } = view.state.selection.main
  return from === matches[index * 2] && to === matches[index * 2 + 1]
}
function navigate(dir: number) {
  if (!matches.length) {
    step = dir
    return
  }
  const p = view.state.selection.main.from
  const at = selected() ? index + dir : lower(p) + (dir < 0 ? -1 : 0)
  index = (at + matches.length / 2) % (matches.length / 2)
  select()
}
function replace(every: boolean) {
  if (!matches.length || worker) return
  if (!every && !selected()) {
    navigate(1)
    return
  }
  perform(every ? 'all' : 'one')
}
term.oninput = (e) => {
  if (!(e as InputEvent).isComposing) schedule(true)
}
term.addEventListener('compositionend', () => schedule(true))
bar.onkeydown = (e) => {
  if (e.isComposing) return
  if (e.key === 'Escape') {
    e.preventDefault()
    close()
  } else if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
    e.preventDefault()
    if (e.target === replacement) replace(e.ctrlKey || e.metaKey)
    else navigate(e.shiftKey ? -1 : 1)
  }
}
export function find(viewArg: EditorView, cmd: string) {
  view = viewArg
  if (cmd === 'close') {
    if (bar.isConnected) close()
    return
  }
  const browsing = cmd === 'next' || cmd === 'prev'
  if (browsing && bar.isConnected) {
    navigate(cmd === 'next' ? 1 : -1)
    return
  }
  const show = cmd === 'replace'
  if (
    bar.isConnected &&
    !browsing &&
    show === !second.hidden &&
    bar.contains(document.activeElement)
  ) {
    close()
    return
  }
  const { from, to } = view.state.selection.main
  const wasOpen = bar.isConnected
  if (!wasOpen) {
    $('#editor').before(bar)
    origin = from
  }
  if (!browsing && from !== to && to - from <= 300 && !selected()) {
    const text = view.state.sliceDoc(from, to)
    if (!text.includes('\n')) term.value = text
  }
  expand(show)
  if (!wasOpen || !selected()) schedule(true)
  term.focus()
  term.select()
  if (show && term.value) {
    replacement.focus()
    replacement.select()
  }
  if (browsing) {
    step = cmd === 'next' ? 1 : -1
    if (step === 1 && to > from) origin = to
  }
}
export function resetFind() {
  if (bar.isConnected) close()
}
