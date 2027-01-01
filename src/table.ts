import { shortcuts } from './ui'
import { chord } from './shortcuts'
import { isolateHistory } from '@codemirror/commands'
import { cellActions, controls, renderCell } from './grid'
import { modal, node, call } from './shared'
import type { EditorView } from '@codemirror/view'

function sizePicker(
  apply: (h: number, w: number) => void,
  current: () => number[],
) {
  const anchor = document.createElement('button')
  anchor.textContent = '选择尺寸 ▾'
  anchor.setAttribute('aria-label', '从网格选择表格尺寸')
  const panel = node('div', 'sizePicker')
  panel.popover = 'auto'
  anchor.popoverTargetElement = panel
  const label = node('span')
  const cells: HTMLButtonElement[] = []
  const show = (i: number) => {
    const w = (i % 6) + 1,
      h = Math.floor(i / 6) + 1
    label.textContent = w + ' 列 × ' + h + ' 数据行'
    cells.forEach((b, k) => {
      b.classList.toggle('chosen', k % 6 < w && Math.floor(k / 6) < h)
      b.tabIndex = k === i ? 0 : -1
    })
  }
  for (let i = 0; i < 60; i++) {
    const b = document.createElement('button')
    const h = Math.floor(i / 6) + 1,
      w = (i % 6) + 1
    b.setAttribute('aria-label', w + ' 列 ' + h + ' 数据行')
    b.onpointerenter = b.onfocus = () => show(i)
    b.onclick = () => {
      panel.hidePopover()
      apply(h, w)
      anchor.focus()
    }
    b.onkeydown = (e) => {
      const delta = { ArrowUp: -6, ArrowDown: 6, ArrowLeft: -1, ArrowRight: 1 }[
        e.key
      ]
      if (delta) {
        e.preventDefault()
        cells[i + delta]?.focus()
      }
    }
    cells.push(b)
    panel.append(b)
  }
  panel.append(label)
  panel.ontoggle = () => {
    if (!panel.matches(':popover-open')) return
    const r = anchor.getBoundingClientRect(),
      [h, w] = current()
    panel.style.left =
      Math.max(4, Math.min(r.left, innerWidth - panel.offsetWidth - 8)) + 'px'
    panel.style.top =
      Math.max(
        4,
        Math.min(r.bottom + 4, innerHeight - panel.offsetHeight - 6),
      ) + 'px'
    const index = (Math.min(10, h) - 1) * 6 + Math.min(6, w) - 1
    show(index)
    cells[index].focus({ preventScroll: true })
  }
  return [anchor, panel]
}

function parse(raw: string) {
  return raw.split('\n').map((line) =>
    line
      .trim()
      .replace(/^\||(?<!\\)\|$/g, '')
      .split(/(?<!\\)\|/)
      .map((v) => v.trim().replaceAll('\\|', '|')),
  )
}

function serialize(rows: string[][], align: string[]) {
  return [rows[0], align, ...rows.slice(1)]
    .map(
      (row) =>
        '| ' +
        row.map((v) => v.replace(/(?<!\\)\|/g, '\\|')).join(' | ') +
        ' |',
    )
    .join('\n')
}
export function startTable(view: EditorView, from: number, header: string) {
  const cols = parse(header)[0]
  if (!cols.length || cols.length > 100 || cols.every((c) => !c)) return false
  const raw = serialize(
    [cols, cols.map(() => '')],
    cols.map(() => '---'),
  )
  view.dispatch({
    changes: { from, to: from + header.length, insert: raw },
    selection: { anchor: from + raw.length },
    userEvent: 'input.table',
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
  })
  requestAnimationFrame(() => {
    for (const table of view.dom.querySelectorAll<HTMLElement>('.tableGrid')) {
      if (view.posAtDOM(table) === from) {
        table.querySelector('td')?.dispatchEvent(new MouseEvent('mousedown'))
        break
      }
    }
  })
  return true
}
// Keep the selection anchor per editor and table across widget rebuilds
// (committing a cell edit re-renders the table DOM).
const rectAnchors = new WeakMap<
  EditorView,
  { from: number; r: number; c: number }
>()
export function tableGrid(raw: string, view: EditorView, from: number) {
  function cellAt(index: number) {
    const dom = view.domAtPos(from)
    const grids = Array.from(
      view.dom.querySelectorAll<HTMLElement>('.tableGrid'),
    )
    const current =
      grids.find((x) => view.posAtDOM(x) === from) ||
      grids.find((x) => x === dom.node)
    return current?.querySelectorAll('th,td')[index]
  }
  const edit = (r: number, c: number) =>
    editTable(view, from, from + raw.length, raw, r, c)

  const grid = node('div', 'tableGrid'),
    table = node('table')
  grid.tabIndex = -1
  // Rectangular multi-selection (Shift+click / Shift+arrows), rows 0 = header.
  const savedAnchor = () => {
    const a = rectAnchors.get(view)
    return a && a.from === from ? { r: a.r, c: a.c } : null
  }
  const rememberAnchor = (p: { r: number; c: number } | null) => {
    if (p) rectAnchors.set(view, { from, r: p.r, c: p.c })
    else rectAnchors.delete(view)
  }
  let rectEnd: { r: number; c: number } | null = null,
    rectBounds: { r1: number; c1: number; r2: number; c2: number } | null = null
  function paintRect() {
    for (const el of table.querySelectorAll('.rectSelected'))
      el.classList.remove('rectSelected')
    grid.classList.toggle('rectActive', !!rectBounds)
    if (!rectBounds) return
    const { r1, c1, r2, c2 } = rectBounds
    const trs = table.querySelectorAll('tr')
    for (let r = r1; r <= r2; r++) {
      const tds = trs[r]?.querySelectorAll('th,td')
      if (!tds) continue
      for (let c = c1; c <= c2 && c < tds.length; c++)
        tds[c].classList.add('rectSelected')
    }
  }
  function clearRect(focusEditor = false) {
    rectEnd = rectBounds = null
    rememberAnchor(null)
    paintRect()
    if (focusEditor) view.focus()
  }
  function setRect(a: { r: number; c: number }, b: { r: number; c: number }) {
    rememberAnchor(a)
    rectEnd = b
    rectBounds = {
      r1: Math.max(0, Math.min(a.r, b.r)),
      c1: Math.max(0, Math.min(a.c, b.c)),
      r2: Math.min(allRows.length - 1, Math.max(a.r, b.r)),
      c2: Math.min(colCount - 1, Math.max(a.c, b.c)),
    }
    paintRect()
    grid.focus()
  }
  function clearRectCells() {
    if (!rectBounds) return
    if (view.state.sliceDoc(from, from + raw.length) !== raw) return
    const next = allRows.map((r) => r.slice())
    for (let r = Math.max(1, rectBounds.r1); r <= rectBounds.r2; r++) {
      for (let c = rectBounds.c1; c <= rectBounds.c2 && c < colCount; c++) {
        while (next[r].length <= c) next[r].push('')
        next[r][c] = ''
      }
    }
    const insert = serialize(next, align)
    view.dispatch({
      changes: { from, to: from + raw.length, insert },
      userEvent: 'input.table',
      annotations: isolateHistory.of('full'),
    })
    view.focus()
  }
  const [header, align, ...body] = parse(raw)
  const colCount = header.length,
    allRows = [header, ...body]
  const handles = controls(
    grid,
    [header, ...body],
    align,
    (insert) => {
      if (view.state.sliceDoc(from, from + raw.length) !== raw) return
      view.dispatch({
        changes: { from, to: from + raw.length, insert },
        selection: { anchor: from + insert.length },
        userEvent: 'input.table',
        annotations: isolateHistory.of('full'),
      })
      view.focus()
    },
    edit,
    serialize,
  )
  ;[header, ...body].forEach((row, i) => {
    const tr = node('tr')
    header.forEach((_, j) => {
      const cell = node(i ? 'td' : 'th')
      renderCell(cell, row[j] || '')
      handles(cell, i, j)
      cell.oncontextmenu = (e) => {
        e.preventDefault()
        e.stopPropagation()
        cell.dispatchEvent(new MouseEvent('mousedown'))
        document.querySelector('.cellEdit')?.dispatchEvent(
          new MouseEvent('contextmenu', {
            clientX: e.clientX,
            clientY: e.clientY,
          }),
        )
      }
      cell.style.textAlign = align[j]?.endsWith(':')
        ? align[j].startsWith(':')
          ? 'center'
          : 'right'
        : 'left'

      cell.onmousedown = (e) => {
        e.preventDefault()
        if (e.button !== 0) return
        if (e.shiftKey) {
          const previous = document.querySelector<HTMLInputElement>('.cellEdit')
          if (previous) {
            previous.blur()
            if (!grid.isConnected) {
              cellAt(i * header.length + j)?.dispatchEvent(
                new MouseEvent('mousedown', { shiftKey: true }),
              )
              return
            }
          }
          const anchor = savedAnchor() || { r: i, c: j }
          setRect(anchor, { r: i, c: j })
          return
        }
        rememberAnchor({ r: i, c: j })
        rectEnd = rectBounds = null
        paintRect()
        const previous = document.querySelector<HTMLInputElement>('.cellEdit')
        if (previous) {
          // Committing replaces the widget, so forward the click to its new cell.
          previous.blur()
          if (!grid.isConnected) {
            cellAt(i * header.length + j)?.dispatchEvent(
              new MouseEvent('mousedown', { altKey: e.altKey }),
            )
            return
          }
        }
        if (e.altKey) {
          edit(i, j)
          return
        }
        const plain = cell.firstChild
        const caret =
          e.detail === 1 &&
          plain?.nodeType === Node.TEXT_NODE &&
          plain.textContent === row[j]
            ? document.caretPositionFromPoint(e.clientX, e.clientY)
            : null
        const input = document.createElement('input')
        input.className = 'cellEdit'
        input.value = row[j] || ''
        input.setAttribute('aria-label', '编辑单元格')
        const rect = cell.getBoundingClientRect()
        Object.assign(input.style, {
          top: rect.top + 'px',
          left: rect.left + 'px',
          width: rect.width + 'px',
          height: rect.height + 'px',
          textAlign: cell.style.textAlign,
        })
        document.body.append(input)
        input.focus()
        if (caret && caret.offsetNode === plain)
          input.setSelectionRange(caret.offset, caret.offset)
        else input.select()
        const bar = cellActions(
          cell,
          input,
          i,
          j,
          header.length,
          align[j],
          (request) => {
            cellAt(0)
              ?.closest('.tableGrid')
              ?.dispatchEvent(
                new CustomEvent('table-action', { detail: request }),
              )
          },
        )
        call('cell', true)
        let active = true,
          selected = false
        function selectRow(on: boolean) {
          selected = on
          tr.classList.toggle('rowSelected', on)
          input.classList.toggle('rowSelected', on)
          if (on) input.select()
        }
        input.onpointerdown = () => selectRow(false)
        input.oninput = () => selectRow(false)
        function copyRow(e: ClipboardEvent) {
          if (!selected || !e.clipboardData) return
          const cells = header.map((_, k) =>
            k === j ? input.value : row[k] || '',
          )
          e.clipboardData.setData('text/plain', cells.join('\t'))
          e.preventDefault()
          if (e.type === 'cut' && i > 0) apply(-header.length, -1)
        }
        input.oncopy = input.oncut = copyRow
        function apply(move = 0, rowChange = 0) {
          if (!active) return
          active = false
          selectRow(false)
          window.removeEventListener('scroll', scrolled, true)
          window.removeEventListener('resize', scrolled)
          bar.remove()
          input.remove()
          call('cell', false)
          const rows = [header, ...body]
          let next = i * header.length + j + move
          const add =
            !rowChange && move > 0 && next >= rows.length * header.length
          if (add) rows.push(header.map(() => ''))
          if (view.state.sliceDoc(from, from + raw.length) !== raw) return
          if (row[j] !== input.value || add || rowChange) {
            while (row.length <= j) row.push('')
            row[j] = input.value
            if (rowChange > 0)
              rows.splice(
                i + 1,
                0,
                header.map(() => ''),
              )
            if (rowChange < 0 && i > 0) {
              rows.splice(i, 1)
              if (rows.length === 1) rows.push(header.map(() => ''))
              next = Math.min(i, rows.length - 1) * header.length + j
            }
            const insert = serialize(rows, align)
            view.dispatch({
              changes: { from, to: from + raw.length, insert },
              selection: { anchor: from + insert.length },
              userEvent: 'input.table',
              annotations: isolateHistory.of('full'),
            })
          }
          if (move && next >= 0) {
            const target = cellAt(next)
            if (target) {
              target.scrollIntoView({ block: 'nearest' })
              target.dispatchEvent(new MouseEvent('mousedown'))
              return
            }
          }
          if (move) view.focus()
        }
        function scrolled(e: Event) {
          if (
            e.target !== input &&
            (e.type === 'resize' ||
              Math.abs(cell.getBoundingClientRect().top - rect.top) > 1 ||
              Math.abs(cell.getBoundingClientRect().left - rect.left) > 1)
          )
            apply()
        }
        window.addEventListener('scroll', scrolled, true)
        window.addEventListener('resize', scrolled)
        input.onblur = () => apply()
        input.onkeydown = (e) => {
          if (e.isComposing) return
          const cmd = shortcuts.get(chord(e).toLowerCase())
          const marker = {
            bold: '**',
            italic: '*',
            code: '`',
            strike: '~~',
            highlight: '==',
            underline: '<u>',
          }[cmd || '']
          if (marker && !selected) {
            e.preventDefault()
            const end = marker === '<u>' ? '</u>' : marker
            const a = input.selectionStart ?? 0,
              b = input.selectionEnd ?? a
            const value = input.value.slice(a, b)
            if (
              a >= marker.length &&
              input.value.slice(a - marker.length, a) === marker &&
              input.value.slice(b, b + end.length) === end
            ) {
              input.setRangeText(
                value,
                a - marker.length,
                b + end.length,
                'select',
              )
            } else {
              input.setRangeText(marker + value + end, a, b, 'end')
              input.setSelectionRange(a + marker.length, b + marker.length)
            }
            return
          }
          if (cmd === 'selectStyle' || cmd === 'selectLine') {
            e.preventDefault()
            selectRow(cmd === 'selectLine')
            input.select()
            return
          }
          if (
            cmd === 'deleteLine' ||
            ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'Backspace')
          ) {
            e.preventDefault()
            if (i > 0) apply(-header.length, -1)
            return
          }
          if (selected) {
            if (e.key === 'Escape') {
              e.preventDefault()
              selectRow(false)
              input.setSelectionRange(input.value.length, input.value.length)
              return
            }
            if (e.key === 'Backspace' || e.key === 'Delete') {
              e.preventDefault()
              if (i > 0) apply(-header.length, -1)
              return
            }
            if (!e.ctrlKey && !e.metaKey) selectRow(false)
          }
          if (!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
            const collapsed = input.selectionStart === input.selectionEnd
            const direction =
              e.key === 'ArrowUp' && i
                ? -header.length
                : e.key === 'ArrowDown' && i < body.length
                  ? header.length
                  : e.key === 'ArrowLeft' &&
                      collapsed &&
                      input.selectionStart === 0 &&
                      j
                    ? -1
                    : e.key === 'ArrowRight' &&
                        collapsed &&
                        input.selectionEnd === input.value.length &&
                        j + 1 < header.length
                      ? 1
                      : 0
            if (direction) {
              e.preventDefault()
              apply(direction)
              return
            }
          }
          if (e.shiftKey && e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
            e.preventDefault()
            input.setRangeText(
              '<br>',
              input.selectionStart || 0,
              input.selectionEnd || 0,
              'end',
            )
            return
          }
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault()
            apply(header.length, 1)
            return
          }
          if (e.key === 'Escape') {
            input.value = row[j] || ''
            apply()
            view.focus()
          } else if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault()
            apply((e.key === 'Tab' ? 1 : header.length) * (e.shiftKey ? -1 : 1))
          }
        }
      }

      tr.append(cell)
    })
    table.append(tr)
  })
  const settings = node('button', 'tableTools', '⋯')
  settings.title = '编辑行、列和对齐方式'
  settings.onmousedown = (e) => {
    e.preventDefault()
    edit(0, 0)
  }
  grid.append(table, settings)
  grid.title = '点击编辑单元格，Shift + 单击选择矩形区域，Alt + 单击调整行列'
  grid.onkeydown = (e) => {
    if (!rectBounds || e.isComposing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      clearRect(true)
      return
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault()
      e.stopPropagation()
      clearRectCells()
      return
    }
    const delta = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    }[e.key]
    if (!delta) return
    e.preventDefault()
    e.stopPropagation()
    const anchor = savedAnchor() || { r: 0, c: 0 }
    const cur = rectEnd || anchor
    const next = {
      r: Math.max(0, Math.min(allRows.length - 1, cur.r + delta[0])),
      c: Math.max(0, Math.min(colCount - 1, cur.c + delta[1])),
    }
    if (e.shiftKey) setRect(anchor, next)
    else setRect(next, next)
  }
  grid.oncopy = (e) => {
    if (!rectBounds || !e.clipboardData) return
    const { r1, c1, r2, c2 } = rectBounds
    const lines: string[] = []
    for (let r = r1; r <= r2; r++)
      lines.push(
        Array.from(
          { length: c2 - c1 + 1 },
          (_, k) => allRows[r][c1 + k] || '',
        ).join('\t'),
      )
    e.clipboardData.setData('text/plain', lines.join('\n'))
    e.preventDefault()
    e.stopPropagation()
  }
  return grid
}
export function editTable(
  view: EditorView,
  from: number,
  to: number,
  raw: string,
  r = 0,
  c = 0,
  prefix = '',
  suffix = '',
  creating = false,
) {
  const dialog = modal(creating ? '插入表格' : '编辑表格'),
    wrap = node('div', 'matrix'),
    bar = node('div', 'dialogBar'),
    bottom = node('div', 'dialogBar')
  const [header, align, ...body] = parse(raw),
    rows = [header, ...body]
  rows.forEach((row) => {
    while (row.length < header.length) row.push('')
  })
  const maxCols = Math.max(...rows.map((row) => row.length), align.length)
  for (const row of rows) while (row.length < maxCols) row.push('')
  while (align.length < maxCols) align.push('---')
  const sizes = node('div', 'dimensions'),
    hint = node('small', '')
  const initial = view.state.doc
  const original = creating ? null : serialize(rows, align)
  const count = (label: string, max: number) => {
    const field = document.createElement('input')
    field.type = 'number'
    field.min = '1'
    field.max = String(max)
    field.setAttribute('aria-label', label)
    sizes.append(node('span', '', label), field)
    field.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault()
        e.stopPropagation()
        resize()
      }
    }
    return field
  }
  const height = count('数据行', Math.max(1000, body.length)),
    width = count('列数', Math.max(200, maxCols))
  const resizeButton = node('button', '', '调整大小')
  sizes.append(resizeButton, hint)
  if (rows.length === 1) rows.push(align.map(() => ''))
  let approve = ''
  function resize() {
    const h = height.valueAsNumber,
      w = width.valueAsNumber
    if (
      !Number.isInteger(h) ||
      !Number.isInteger(w) ||
      h < 1 ||
      w < 1 ||
      h > Number(height.max) ||
      w > Number(width.max) ||
      h * w > 15000
    ) {
      hint.textContent = '请输入正整数，数据区最多 15000 格'
      return false
    }
    let removed = 0
    rows.forEach((row, i) =>
      row.forEach((v, j) => {
        if ((i > h || j >= w) && v.trim()) removed++
      }),
    )
    const key = h + 'x' + w
    if (removed && !creating && approve !== key) {
      hint.textContent = '将移除 ' + removed + ' 个非空单元格，请再次确认'
      approve = key
      return false
    }
    while (align.length < w) align.push('---')
    align.length = w
    while (rows.length <= h) rows.push([])
    rows.length = h + 1
    rows.forEach((row) => {
      while (row.length < w) row.push('')
      row.length = w
    })
    r = Math.min(r, h)
    c = Math.min(c, w - 1)
    paint()
    return true
  }
  resizeButton.onclick = () => resize()
  sizes.oninput = wrap.oninput = () => {
    approve = ''
    hint.textContent = ''
  }
  function paint() {
    height.value = String(rows.length - 1)
    width.value = String(align.length)
    approve = ''
    hint.textContent = ''
    wrap.replaceChildren()
    rows.forEach((row, i) => {
      const group = node('div')
      row.forEach((value, j) => {
        const el = document.createElement('input')
        el.value = value
        el.placeholder = i ? '' : '标题 ' + (j + 1)
        el.oninput = () => (row[j] = el.value)
        el.onfocus = () => {
          r = i
          c = j
        }
        el.onkeydown = (e) => {
          if (e.isComposing) return
          if (
            (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) ||
            (e.key === 'Tab' &&
              !e.shiftKey &&
              i === rows.length - 1 &&
              j === align.length - 1)
          ) {
            e.preventDefault()
            r = i + 1
            if (r === rows.length) rows.push(align.map(() => ''))
            if (e.key === 'Tab') c = 0
            paint()
          }
        }
        group.append(el)
      })
      wrap.append(group)
    })
    const current = wrap.children[r].children[c] as HTMLInputElement
    current.focus()
    current.select()
  }
  function button(label: string, action: () => void) {
    const b = node('button', '', label)
    b.onclick = () => {
      action()
      paint()
    }
    bar.append(b)
  }
  button('＋ 行', () =>
    rows.splice(
      ++r,
      0,
      align.map(() => ''),
    ),
  )
  button('＋ 列', () => {
    align.splice(++c, 0, '---')
    rows.forEach((row) => row.splice(c, 0, ''))
  })
  button('删除行', () => {
    if (r > 0 && rows.length > 2) {
      rows.splice(r, 1)
      r--
    }
  })
  button('删除列', () => {
    if (align.length > 1) {
      align.splice(c, 1)
      rows.forEach((row) => row.splice(c, 1))
      c = Math.max(c - 1, 0)
    }
  })
  ;['左对齐', '居中', '右对齐'].forEach((s, i) =>
    button(s, () => (align[c] = [':---', ':---:', '---:'][i])),
  )
  const save = node('button', 'primary', '确定'),
    cancel = node('button', '', '取消')
  cancel.onclick = () => dialog.close()
  save.onclick = () => {
    if (initial !== view.state.doc) {
      hint.textContent = '文档已改变，请重新打开表格'
      return
    }
    if (
      (height.valueAsNumber !== rows.length - 1 ||
        width.valueAsNumber !== align.length) &&
      !resize()
    )
      return
    const value = serialize(rows, align)
    const insert = prefix + value + suffix
    if (value !== original && initial.sliceString(from, to) !== insert) {
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor: from + insert.length },
        userEvent: 'input.table',
        annotations: isolateHistory.of('full'),
        scrollIntoView: true,
      })
    }
    dialog.close()
  }
  bottom.append(cancel, save)
  const [pick, panel] = sizePicker(
    (h, w) => {
      height.value = String(h)
      width.value = String(w)
      resize()
    },
    () => [rows.length - 1, align.length],
  )
  bar.prepend(pick)
  dialog.append(sizes, bar, wrap, bottom, panel)
  dialog.onkeydown = (e) => {
    if (!e.isComposing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      save.click()
    }
  }
  dialog.onclose = () => {
    if (panel.matches(':popover-open')) panel.hidePopover()
    dialog.onkeydown = null
    view.focus()
  }
  paint()
}
