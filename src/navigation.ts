import type { ChangeDesc } from '@codemirror/state'
import { ctx, emit, node } from './shared'

// Worker positions refer to its latest accepted snapshot, including while
// the user is typing faster than the worker can publish the next outline.
let offsets: ChangeDesc | undefined
export function trackEdits(changes?: ChangeDesc) {
  offsets = changes ? (offsets?.composeDesc(changes) ?? changes) : undefined
}
export function mapped(pos: number) {
  return offsets?.mapPos(pos, 1) ?? pos
}

export class HeadingList {
  private indices: number[] = []
  private first = -1
  private last = -1
  private frame = 0
  private current = -1
  private virtual = false
  private sheet = node('div', 'headingSheet')
  constructor(
    private panel: HTMLElement,
    private height: number,
    private row: (index: number) => HTMLElement,
  ) {
    panel.append(this.sheet)
    panel.onscroll = () => {
      if (this.virtual && !this.frame)
        this.frame = requestAnimationFrame(() => {
          this.frame = 0
          this.paint()
        })
    }
    panel.onkeydown = (e) => {
      if (
        !['Home', 'End', 'ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'].includes(
          e.key,
        )
      )
        return
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-slot]')
      if (!row) return
      e.preventDefault()
      e.stopPropagation()
      const step = Math.max(1, Math.floor(panel.clientHeight / height) - 1)
      let i = Number(row.dataset.slot)
      if (e.key === 'Home') i = 0
      else if (e.key === 'End') i = this.indices.length - 1
      else
        i +=
          { ArrowDown: 1, ArrowUp: -1, PageDown: step, PageUp: -step }[e.key] ??
          0
      i = Math.max(0, Math.min(this.indices.length - 1, i))
      this.reveal(i)?.focus({ preventScroll: true })
    }
  }
  reset(indices: number[]) {
    this.first = this.last = -1
    this.indices = indices
    this.virtual = indices.length > 120
    this.sheet.classList.toggle('virtual', this.virtual)
    this.sheet.style.height = this.virtual
      ? indices.length * this.height + 'px'
      : ''
    this.paint()
  }
  private paint() {
    const top = this.panel.scrollTop,
      limit = this.indices.length
    const first = this.virtual
      ? Math.max(0, Math.min(limit - 1, Math.floor(top / this.height)) - 10)
      : 0
    const last = this.virtual
      ? Math.min(
          limit,
          first +
            Math.ceil((this.panel.clientHeight || innerHeight) / this.height) +
            22,
        )
      : limit
    if (this.first === first && this.last === last) return
    const old = new Map<number, HTMLElement>()
    if (this.first !== -1)
      for (const n of Array.from(this.sheet.children) as HTMLElement[])
        old.set(Number(n.dataset.slot), n)
    this.first = first
    this.last = last
    if (!old.size) this.sheet.replaceChildren()
    if (!limit) {
      this.sheet.append(node('p', 'empty', '暂无标题'))
      return
    }
    for (const [slot, n] of old) if (slot < first || slot >= last) n.remove()
    for (let slot = first; slot < last; slot++) {
      if (old.has(slot)) continue
      const index = this.indices[slot],
        el = this.row(index)
      el.dataset.index = String(index)
      el.dataset.slot = String(slot)
      el.classList.toggle('current', index === this.current)
      if (this.virtual) {
        el.style.top = slot * this.height + 'px'
        el.style.height = this.height - 2 + 'px'
        el.setAttribute('aria-posinset', String(slot + 1))
        el.setAttribute('aria-setsize', String(limit))
      }
      this.sheet.insertBefore(el, this.sheet.children[slot - first] || null)
    }
  }
  focus(index: number) {
    const slot = this.indices.indexOf(index)
    if (slot >= 0) this.reveal(slot)?.focus({ preventScroll: true })
  }
  private reveal(slot: number) {
    if (this.virtual) {
      const y = slot * this.height,
        h = this.panel.clientHeight || innerHeight
      if (y < this.panel.scrollTop) this.panel.scrollTop = y
      else if (y + this.height > this.panel.scrollTop + h)
        this.panel.scrollTop = y + this.height - h + 12
      this.paint()
    }
    const el = this.sheet.querySelector<HTMLElement>(
      '[data-slot="' + slot + '"]',
    )
    if (!this.virtual) el?.scrollIntoView({ block: 'nearest' })
    return el
  }
  highlight(index: number, scroll: boolean, force = false) {
    if (this.current === index && !force) return
    this.current = index
    this.sheet.querySelector('.current')?.classList.remove('current')
    if (index < 0) return
    const el = scroll
      ? this.reveal(this.indices.indexOf(index))
      : this.sheet.querySelector<HTMLElement>('[data-index="' + index + '"]')
    el?.classList.add('current')
  }
}
// Reuse the scroll container when a delayed heading index arrives.
const tables = new WeakMap<HTMLElement, HeadingList>()
export function contents(el: HTMLElement) {
  const existing = tables.get(el)
  if (existing) {
    const slot = el.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.slot
      : undefined
    existing.reset(ctx.headings.map((_, i) => i))
    if (slot !== undefined)
      existing.focus(Math.min(Number(slot), ctx.headings.length - 1))
    return
  }
  el.onmousedown = (e) => e.preventDefault()
  const list = new HeadingList(el, 32, (i) => {
    const h = ctx.headings[i]
    const row = node('button', 'tocEntry', h.title)
    row.title = h.title
    row.style.paddingLeft = h.depth * 16 + 'px'
    row.onclick = () => emit('jump', mapped(ctx.headings[i].pos))
    return row
  })
  tables.set(el, list)
  list.reset(ctx.headings.map((_, i) => i))
}
