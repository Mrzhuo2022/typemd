import { node, call, emit, notice } from './shared'
import { popup } from './files'
import {
  createElement,
  AlignLeft,
  AlignCenter,
  AlignRight,
  TableProperties,
  BetweenHorizontalEnd,
  BetweenVerticalEnd,
  Ellipsis,
  Trash2,
} from 'lucide'
import MarkdownIt from 'markdown-it'
import { mediaRules } from './media'
import mark from 'markdown-it-mark'
import sub from 'markdown-it-sub'
import sup from 'markdown-it-sup'
import clean from 'dompurify'
let md: InstanceType<typeof MarkdownIt>
export function renderCell(cell: HTMLElement, value: string) {
  if (!/[~*_`\[<$^=]|https?:/.test(value)) {
    cell.textContent = value
    return
  }
  md ??= new MarkdownIt({ html: false, linkify: true })
    .use(mediaRules)
    .use(mark)
    .use(sub)
    .use(sup)
  const body = clean.sanitize(md.renderInline(value), {
    RETURN_DOM: true,
    ALLOWED_TAGS: [
      'strong',
      'em',
      'a',
      'code',
      's',
      'sub',
      'sup',
      'br',
      'mark',
      'kbd',
      'u',
      'img',
    ],
    ALLOWED_ATTR: ['href', 'title', 'alt'],
  })
  if (!body) {
    cell.textContent = value
    return
  }
  for (const img of body.querySelectorAll('img'))
    img.replaceWith(img.alt || '图片')
  for (const a of body.querySelectorAll('a')) {
    const url = a.getAttribute('href') || ''
    a.removeAttribute('href')
    a.className = 'link'
    a.title = url
    a.onmousedown = (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        e.stopPropagation()
        emit('linkTo', url)
      }
    }
  }
  cell.replaceChildren(...body.childNodes)
}
type Request = {
  op: string
  r: number
  c: number
  target?: number
  values?: string[][]
}
export function controls(
  grid: HTMLElement,
  rows: string[][],
  align: string[],
  commit: (text: string) => void,
  edit: (i: number, j: number) => void,
  serialize: (rows: string[][], align: string[]) => string,
) {
  const total = rows[0].length
  function run({ op, r, c, target, values }: Request) {
    if (op === 'removeTable') {
      commit('')
      return
    }
    if (op === 'edit') {
      edit(r, c)
      return
    }
    if (op === 'copy') {
      call('clipboard', rows.map((row) => row.join('\t')).join('\n'))
        .then(() => notice('已复制表格，可粘贴到电子表格'))
        .catch(notice)
      return
    }
    if (op === 'copyRow' || op === 'copyCol') {
      call(
        'clipboard',
        op === 'copyRow'
          ? rows[r].join('\t')
          : rows.map((row) => row[c] || '').join('\n'),
      )
        .then(() => notice('已复制'))
        .catch(notice)
      return
    }
    const next = rows.map((row) => {
      const copy = row.slice()
      while (copy.length < total) copy.push('')
      return copy
    })
    const format = align.slice()
    const blank = () => Array(total).fill('')
    const move = <T>(items: T[], index: number, dest: number) =>
      items.splice(dest, 0, ...items.splice(index, 1))
    switch (op) {
      case 'left':
        format[c] = ':---'
        break
      case 'right':
        format[c] = '---:'
        break
      case 'center':
        format[c] = ':---:'
        break
      case 'reset':
        format[c] = '---'
        break
      case 'above':
      case 'below':
        next.splice(Math.max(1, r + Number(op === 'below')), 0, blank())
        break
      case 'duplicate':
        next.splice(r + 1, 0, next[r].slice())
        break
      case 'removeRow':
        if (!r) return
        next.splice(r, 1)
        if (next.length === 1) next.push(blank())
        break
      case 'before':
      case 'after': {
        const index = c + Number(op === 'after')
        format.splice(index, 0, '---')
        next.forEach((row) => row.splice(index, 0, ''))
        break
      }
      case 'removeCol':
        if (total <= 1) return
        format.splice(c, 1)
        next.forEach((row) => row.splice(c, 1))
        break
      case 'moveRow':
        if (!r || !target || target >= next.length || target === r) return
        move(next, r, target)
        break
      case 'moveCol':
        if (target == null || target < 0 || target >= total || target === c)
          return
        move(format, c, target)
        next.forEach((row) => move(row, c, target))
        break
      case 'paste': {
        if (!values?.length) return
        const width = values.reduce(
          (max, row) => Math.max(max, c + row.length),
          total,
        )
        if (
          width > 200 ||
          width * Math.max(next.length, r + values.length) > 15000
        ) {
          notice('粘贴的表格过大，未修改内容')
          return
        }
        while (next.length < r + values.length) next.push(blank())
        while (format.length < width) format.push('---')
        for (const row of next) while (row.length < width) row.push('')
        values.forEach((row, i) =>
          row.forEach((value, j) => (next[r + i][c + j] = value)),
        )
        break
      }
      default:
        return
    }
    commit(serialize(next, format))
  }
  grid.addEventListener('table-action', (e) =>
    run((e as CustomEvent<Request>).detail),
  )
  let drag: { r: number; c: number; row: boolean } | undefined
  function handles(cell: HTMLElement, r: number, c: number) {
    const row = r > 0
    if (!r || !c) {
      const handle = node('span', row ? 'moveRow' : 'moveCol')
      handle.title = row ? '拖动此行' : '拖动此列'
      handle.draggable = true
      handle.onmousedown = (e) => e.stopPropagation()
      handle.ondragstart = (e) => {
        e.stopPropagation()
        if (!e.dataTransfer) return
        drag = { r, c, row }
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData(
          'application/x-typemd-grid',
          row ? 'row' : 'column',
        )
        grid.classList.add('moving')
      }
      handle.ondragend = () => {
        drag = undefined
        grid.classList.remove('moving')
        cell.classList.remove('dropHere')
      }
      cell.append(handle)
    }
    cell.ondragover = (e) => {
      if (!drag || (drag.row && !r)) return
      e.preventDefault()
      e.stopPropagation()
      cell.classList.add('dropHere')
    }
    cell.ondragleave = () => cell.classList.remove('dropHere')
    cell.ondrop = (e) => {
      if (!drag) return
      e.preventDefault()
      e.stopPropagation()
      cell.classList.remove('dropHere')
      run({
        op: drag.row ? 'moveRow' : 'moveCol',
        r: drag.r,
        c: drag.c,
        target: drag.row ? r : c,
      })
      drag = undefined
    }
  }
  return handles
}

export function cellActions(
  cell: HTMLElement,
  input: HTMLInputElement,
  r: number,
  c: number,
  cols: number,
  format: string,
  send: (req: Request) => void,
) {
  const bar = node('div', 'gridBar')
  bar.setAttribute('role', 'toolbar')
  const run = (op: string, target?: number) => send({ op, r, c, target })
  const menu = (x: number, y: number) => {
    input.blur()
    popup(x, y, [
      ['调整表格…', () => run('edit')],
      ['复制为制表符分隔文本', () => run('copy')],
      ['删除表格', () => run('removeTable')],
      null,
      ...(r
        ? [['在上方插入行', () => run('above')] as [string, () => void]]
        : []),
      ['在下方插入行', () => run('below')],
      ['复制当前行', () => run('copyRow')],
      ['在下方重复此行', () => run('duplicate')],
      ...(r
        ? [['删除当前行', () => run('removeRow')] as [string, () => void]]
        : []),
      null,
      ['在左侧插入列', () => run('before')],
      ['在右侧插入列', () => run('after')],
      ['复制当前列', () => run('copyCol')],
      ...(cols > 1
        ? [['删除当前列', () => run('removeCol')] as [string, () => void]]
        : []),
      null,
      ['左对齐', () => run('left'), format === ':---'],
      ['居中', () => run('center'), format === ':---:'],
      ['右对齐', () => run('right'), format === '---:'],
      ['默认对齐', () => run('reset'), format === '---'],
    ])
  }
  for (const [op, title, ico, active] of [
    ['edit', '调整表格', TableProperties, false],
    ['left', '左对齐', AlignLeft, format === ':---'],
    ['center', '居中', AlignCenter, format === ':---:'],
    ['right', '右对齐', AlignRight, format === '---:'],
    ['below', '在下方插入行', BetweenHorizontalEnd, false],
    ['after', '在右侧插入列', BetweenVerticalEnd, false],
    ['more', '更多表格操作', Ellipsis, false],
    ['removeTable', '删除表格', Trash2, false],
  ] as const) {
    const b = node('button', active ? 'selected' : '')
    b.title = title
    if (op === 'removeTable') b.className = 'removeTable'
    b.setAttribute('aria-label', title)
    b.append(createElement(ico, { width: 15, height: 15, 'stroke-width': 1.7 }))
    b.onmousedown = (e) => e.preventDefault()
    b.onclick = (e) => {
      if (op === 'more') menu(e.clientX, e.clientY)
      else {
        input.blur()
        run(op)
      }
    }
    bar.append(b)
  }
  input.oncontextmenu = (e) => {
    e.preventDefault()
    menu(e.clientX, e.clientY)
  }
  input.onpaste = (e) => {
    const value = e.clipboardData?.getData('text/plain')
    if (!value || !value.includes('\t')) return
    e.preventDefault()
    const values = value
      .replace(/\r\n?/g, '\n')
      .replace(/\n$/, '')
      .split('\n')
      .map((line) => line.split('\t'))
    input.blur()
    send({ op: 'paste', r, c, values })
  }
  document.body.append(bar)
  const box = cell.closest('.tableGrid')!.getBoundingClientRect(),
    rect = cell.getBoundingClientRect()
  const full = Math.min(box.right, innerWidth - 8) - Math.max(5, box.left)
  if (full >= bar.offsetWidth) bar.style.width = full + 'px'
  const w = bar.offsetWidth,
    h = bar.offsetHeight
  const left = Math.max(5, Math.min(innerWidth - w - 8, box.left))
  const right = Math.max(5, Math.min(innerWidth - w - 8, box.right - w))
  const above = box.top - h - 1,
    below = box.bottom + 1
  const candidates = [
    [left, above],
    [right, above],
    [right, below],
    [left, below],
  ]
  const editor = cell.closest('.cm-editor')!
  const obstacles: DOMRect[] = []
  const range = document.createRange()
  for (const line of editor.querySelectorAll('.cm-line')) {
    const bounds = line.getBoundingClientRect()
    if (!line.textContent && !line.querySelector('img')) continue
    if (bounds.bottom < above || bounds.top > below + h) continue
    range.selectNodeContents(line)
    obstacles.push(...range.getClientRects())
  }
  const [x, y] = candidates.find(
    ([x, y]) =>
      y > 43 &&
      y + h < innerHeight - 30 &&
      !obstacles.some(
        (r) =>
          r.width &&
          ((x < r.right && x + 190 > r.left) ||
            (x + w - 25 < r.right && x + w > r.left)) &&
          y + 2 < r.bottom &&
          y + h - 2 > r.top,
      ),
  ) || [left, rect.top > 85 ? rect.top - h - 4 : rect.bottom + 4]
  bar.style.left = x + 'px'
  bar.style.top = y + 'px'
  return bar
}
