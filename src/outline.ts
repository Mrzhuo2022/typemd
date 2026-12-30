import { $, ctx, node, emit, call, notice } from './shared'
import { icon, settings } from './ui'
import { HeadingList, mapped } from './navigation'
import { popup } from './files'
import { slugger, documentHeadings } from './headings'
import type { EditorView } from '@codemirror/view'

export function setupOutline(view: EditorView) {
  const panel = $('#outline')
  let current = -1,
    folded = new Set<number>()
  let visibleIndex: number[] = []
  let parents: number[] = []
  const branch = (i: number) =>
    ctx.headings[i + 1]?.depth > ctx.headings[i].depth
  const toggle = (i: number) => {
    if (folded.has(i)) folded.delete(i)
    else folded.add(i)
    update(false)
  }
  function section(index: number) {
    const doc = view.state.doc
    const all = Array.from(documentHeadings(doc))
    const at = all.findIndex((h) => h.pos === mapped(ctx.headings[index].pos))
    if (at < 0) return notice('标题已经变化，请重新选择')
    const h = all[at]
    let last = at + 1
    while (last < all.length && all[last].depth > h.depth) last++
    const end = all[last]?.pos ?? doc.length
    view.dispatch({
      selection: { anchor: h.pos, head: end },
      scrollIntoView: true,
    })
    view.focus()
  }
  function menu(e: MouseEvent, i: number) {
    e.preventDefault()
    e.stopPropagation()
    const list = ctx.headings
    popup(e.clientX, e.clientY, [
      ['转到标题', () => emit('jump', mapped(list[i].pos))],
      ['选择整个章节', () => section(i)],
      [
        '复制标题链接',
        async () => {
          const slug = slugger()
          for (let j = 0; j < i; j++) slug(list[j].title)
          await call(
            'clipboard',
            '[' +
              list[i].title.replace(/[[\]]/g, '\\$&') +
              '](#' +
              slug(list[i].title) +
              ')',
          )
          notice('已复制标题链接')
        },
      ],
      null,
      [
        '全部折叠',
        () => {
          folded = new Set(list.map((_, i) => i).filter(branch))
          update(false)
        },
      ],
      [
        '全部展开',
        () => {
          folded.clear()
          update(false)
        },
      ],
    ])
  }
  const rows = new HeadingList(panel, 38, (i) => {
    const { title, depth } = ctx.headings[i]
    const row = node('button', 'heading', title)
    row.title = title
    row.style.paddingLeft = 18 + (depth - 1) * 17 + 'px'
    row.onclick = () => emit('jump', mapped(ctx.headings[i].pos))
    row.oncontextmenu = (e) => menu(e, i)
    if (branch(i)) {
      const arrow = icon('down', 13)
      arrow.classList.add('outlineToggle')
      arrow.style.left = 2 + (depth - 1) * 17 + 'px'
      arrow.classList.toggle('folded', folded.has(i))
      row.setAttribute('aria-expanded', String(!folded.has(i)))
      arrow.onclick = (e) => {
        e.stopPropagation()
        toggle(i)
        view.focus()
      }
      row.prepend(arrow)
    }
    row.onkeydown = (e) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return
      e.preventDefault()
      if (branch(i) && folded.has(i) === (e.key === 'ArrowRight')) toggle(i)
      const target = e.key === 'ArrowLeft' && !folded.has(i) ? parents[i] : i
      rows.focus(target)
    }
    return row
  })
  function update(reset = false) {
    if (reset) {
      folded.clear()
      current = -1
      panel.scrollTop = 0
    }
    const visible: number[] = [],
      stack: number[] = []
    visibleIndex = []
    parents = []
    ctx.headings.forEach(({ depth }, i) => {
      while (stack.length && ctx.headings[stack.at(-1)!].depth >= depth)
        stack.pop()
      const parent = stack.at(-1) ?? -1
      parents.push(parent)
      const hidden =
        parent >= 0 && (folded.has(parent) || visibleIndex[parent] !== parent)
      visibleIndex.push(hidden ? visibleIndex[parent] : i)
      if (!hidden) visible.push(i)
      stack.push(i)
    })
    rows.reset(visible)
    rows.highlight(visibleIndex[current] ?? -1, false, true)
  }
  function highlight(p: number, force = false) {
    let lo = 0,
      hi = ctx.headings.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (mapped(ctx.headings[mid].pos) <= p) lo = mid + 1
      else hi = mid
    }
    current = Math.max(0, lo - 1)
    rows.highlight(
      visibleIndex[current] ?? -1,
      settings.sidebar && settings.side === 'outline',
      force,
    )
  }
  new ResizeObserver(() => {
    if (panel.clientHeight) highlight(view.state.selection.main.head, true)
  }).observe(panel)
  function reconcile(next: typeof ctx.headings) {
    const positions = new Set(
      [...folded].map((i) => mapped(ctx.headings[i].pos)),
    )
    folded.clear()
    if (positions.size)
      next.forEach((h, i) => {
        if (positions.has(h.pos)) folded.add(i)
      })
  }
  return { highlight, update, reconcile }
}
