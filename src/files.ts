import { $, call, basename, node, emit, modal, notice, stored } from './shared'
import { settings, apply, icon } from './ui'

type Item = {
  file: string
  name: string
  folder: boolean
  dir: string
  relative?: string
  modified?: number
  preview?: string
}
type Option = [string, () => unknown, boolean?] | null
const isDocument = (file: string) =>
  /\.(md|markdown|mdown|txt|mkd|mdx)$/i.test(file)
const filter = $('#filter') as HTMLInputElement
const panel = $('#tree')
const expanded = new Set<string>()
const menu = node('div', 'fileMenu')
menu.hidden = true
menu.setAttribute('role', 'menu')
document.body.append(menu)
let returnFocus: HTMLElement | null = null
function hide() {
  if (menu.hidden) return
  const restore = menu.contains(document.activeElement)
  menu.hidden = true
  menu.replaceChildren()
  if (restore && returnFocus?.isConnected)
    returnFocus.focus({ preventScroll: true })
  returnFocus = null
}
window.addEventListener('blur', hide)
document.addEventListener('pointerdown', (e) => {
  if (!menu.contains(e.target as Node)) hide()
})
menu.onkeydown = (e) => {
  const keys = Array.from(menu.querySelectorAll('button'))
  if (e.key === 'Escape') {
    hide()
    return
  }
  if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
  e.preventDefault()
  keys[
    (keys.indexOf(e.target as HTMLButtonElement) +
      (e.key === 'ArrowDown' ? 1 : -1) +
      keys.length) %
      keys.length
  ]?.focus()
}
export function popup(
  x: number,
  y: number,
  options: Option[],
  restore?: HTMLElement,
) {
  returnFocus = restore || (document.activeElement as HTMLElement | null)
  menu.replaceChildren()
  for (const item of options) {
    if (!item) {
      menu.append(node('hr'))
      continue
    }
    const [title, fn, tick] = item
    const b = node('button', '', title)
    b.setAttribute('role', 'menuitem')
    b.prepend(tick ? icon('yes', 13) : node('i'))
    b.onclick = () => {
      hide()
      Promise.resolve().then(fn).catch(notice)
    }
    menu.append(b)
  }
  menu.hidden = false
  menu.style.left =
    Math.max(5, Math.min(x, innerWidth - menu.offsetWidth - 6)) + 'px'
  menu.style.top =
    Math.max(5, Math.min(y, innerHeight - menu.offsetHeight - 6)) + 'px'
  menu.querySelector('button')?.focus({ preventScroll: true })
}
export function askName(title: string, value: string, dir: string) {
  return new Promise<string | null>((resolve) => {
    const d = modal(title),
      input = document.createElement('input'),
      buttons = node('div', 'dialogBar'),
      ok = node('button', 'primary', '确定'),
      cancel = node('button', '', '取消')
    input.value = value
    input.setAttribute('aria-label', '名称')
    const parent = node('p', 'fileParent', dir)
    parent.title = dir
    d.append(parent, input, buttons)
    buttons.append(cancel, ok)
    cancel.onclick = () => d.close()
    let name: string | null = null
    ok.onclick = () => {
      if (input.value.trim()) {
        name = input.value.trim()
        d.close()
      } else input.focus()
    }
    d.addEventListener('close', () => resolve(name), { once: true })
    input.onkeydown = (e) => {
      if (!e.isComposing && e.key === 'Enter') {
        e.preventDefault()
        ok.click()
      }
    }
    input.focus()
    input.setSelectionRange(
      0,
      value.lastIndexOf('.') > 0 ? value.lastIndexOf('.') : value.length,
    )
  })
}

const storedPaths = (key: string): string[] => stored(key, [])
export function locations() {
  return [...new Set([...storedPaths('pins'), ...storedPaths('folders')])]
}
export function visited(root: string) {
  if (root)
    localStorage.folders = JSON.stringify(
      [root, ...storedPaths('folders').filter((f) => f !== root)].slice(0, 12),
    )
}
function pin(file: string) {
  const pins = storedPaths('pins')
  localStorage.pins = JSON.stringify(
    pins.includes(file) ? pins.filter((x) => x !== file) : [file, ...pins],
  )
  emit('refreshTree')
}
function within(file: string, old: string) {
  return (
    file === old || file.startsWith(old + '/') || file.startsWith(old + '\\')
  )
}
export function remapPath(file: string, old: string, target: string) {
  return within(file, old)
    ? target
      ? target + file.slice(old.length)
      : ''
    : file
}
export function relocate(old: string, target: string) {
  const map = (p: string) => remapPath(p, old, target)
  for (const key of ['recent', 'folders', 'pins']) {
    const paths = [...new Set(storedPaths(key).map(map).filter(Boolean))]
    localStorage.setItem(key, JSON.stringify(paths))
  }
  localStorage.positions = JSON.stringify(
    Object.fromEntries(
      Object.entries(stored('positions', {}))
        .map(([p, v]) => [map(p), v])
        .filter(([p]) => p),
    ),
  )
  const next = Array.from(expanded, map).filter(Boolean)
  expanded.clear()
  next.forEach((p) => expanded.add(p))
}
export function showNew(dir: string) {
  expanded.add(dir)
  filter.value = ''
}
let lastRoot = '',
  generation = 0,
  dragged: Item | undefined

function showSorting(x: number, y: number) {
  const change = (key: string, value: any) => {
    settings[key] = value
    apply()
    emit('refreshTree')
  }
  const sorts = [
    ['natural', '自然顺序'],
    ['alpha', '按名称'],
    ['modified', '修改时间'],
    ['created', '创建时间'],
  ]
  popup(x, y, [
    ...sorts.map(([key, label]): Option => [
      label,
      () => change('order', key),
      settings.order === key,
    ]),
    null,
    ['升序', () => change('descending', false), !settings.descending],
    ['降序', () => change('descending', true), settings.descending],
    [
      settings.side === 'articles' ? '按文件夹分组' : '文件夹优先',
      () => change('group', !settings.group),
      settings.group,
    ],
  ])
}
function fileActions(item: Item, root: string, x: number, y: number) {
  const { file, dir, folder } = item
  const canEdit = !!root && within(file, root) && file !== root
  // Other files are not documents: they are shown where they live instead.
  const options: Option[] =
    folder || isDocument(file)
      ? [
          [folder ? '打开文件夹' : '打开', () => emit('open', file)],
          ['在新窗口打开', () => call('window', file)],
        ]
      : [['在文件管理器中显示', () => call('show', file)]]
  if (folder && root && within(file, root))
    options.push(
      null,
      ['新建文档…', () => emit('newFile', file)],
      ['新建文件夹…', () => emit('newFolder', file)],
    )
  if (folder)
    options.push([
      storedPaths('pins').includes(file) ? '取消置顶' : '置顶文件夹',
      () => pin(file),
    ])
  if (canEdit) {
    options.push(null, [
      '重命名…',
      () => emit('modify', { ...item, kind: 'rename' }),
    ])
    if (!folder)
      options.push([
        '创建副本…',
        () => emit('modify', { ...item, kind: 'duplicate' }),
      ])
    options.push([
      '移到回收站…',
      () => emit('modify', { ...item, kind: 'trash' }),
    ])
  }
  options.push(
    null,
    ['在文件管理器中显示', () => call('show', file)],
    ['复制路径', () => call('clipboard', file)],
  )
  if (!folder) options.push(['插入文档链接', () => emit('fileLink', file)])
  if (root)
    options.push(null, [
      '撤销移动或重命名',
      () => emit('modify', { kind: 'undo' }),
    ])
  if (!root)
    options.push([
      '从最近使用中移除',
      () => {
        for (const key of ['pins', 'folders', 'recent'])
          localStorage.setItem(
            key,
            JSON.stringify(storedPaths(key).filter((x) => x !== file)),
          )
        emit('refreshTree')
      },
    ])
  popup(x, y, options)
}
function dragTarget(el: HTMLElement, dir: string) {
  el.ondragover = (e) => {
    if (!dragged || dragged.file === dir) return
    e.preventDefault()
    e.stopPropagation()
    el.classList.add('dropTarget')
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
  }
  el.ondragleave = () => el.classList.remove('dropTarget')
  el.ondrop = (e) => {
    el.classList.remove('dropTarget')
    if (!dragged) return
    e.preventDefault()
    e.stopPropagation()
    if (dragged.dir !== dir && dragged.file !== dir)
      emit('modify', { ...dragged, dir, kind: 'move' })
    dragged = undefined
  }
}
$('#editor').addEventListener(
  'drop',
  (e) => {
    if (!dragged) return
    e.preventDefault()
    e.stopPropagation()
    emit('fileLink', { file: dragged.file, x: e.clientX, y: e.clientY })
    dragged = undefined
  },
  true,
)

export function folderMenu(cmd: string, root: string) {
  const b = $('[data-action="' + cmd + '"]'),
    r = b.getBoundingClientRect()
  if (cmd === 'sort') {
    showSorting(r.left, r.bottom + 3)
    return
  }

  const opts: Option[] = [
    ['打开文件夹…', () => emit('folder')],
    ['在文件夹中查找…', () => emit('searchLibrary')],
    ['刷新', () => emit('refreshTree')],
    [
      '显示隐藏文件',
      () => {
        settings.showHidden = !settings.showHidden
        apply()
        emit('refreshTree')
      },
      settings.showHidden,
    ],
    [
      '显示非 Markdown 文件',
      () => {
        settings.showOther = !settings.showOther
        apply()
        emit('refreshTree')
      },
      settings.showOther,
    ],
  ]
  if (root)
    opts.push(
      [
        storedPaths('pins').includes(root)
          ? '取消置顶当前文件夹'
          : '置顶当前文件夹',
        () => pin(root),
      ],
      [
        '收起所有文件夹',
        () => {
          expanded.clear()
          emit('refreshTree')
        },
      ],
      ['撤销移动或重命名', () => emit('modify', { kind: 'undo' })],
      ['关闭文件夹', () => emit('closeFolder')],
    )
  if (locations().length)
    opts.push(
      null,
      ...locations().map((p): Option => [
        (storedPaths('pins').includes(p) ? '★  ' : '') + basename(p),
        () => emit('open', p),
        p === root,
      ]),
    )
  popup(r.left, r.bottom + 3, opts)
}

export async function renderFiles(root: string, activeFile: string) {
  const id = ++generation
  if (lastRoot !== root) {
    lastRoot = root
    expanded.clear()
    filter.value = ''
  }
  const query = filter.value,
    articles = settings.side === 'articles'
  const recursive = articles || !!query
  const heading = $('#root')
  heading.textContent = root ? basename(root) : '最近使用'
  heading.title = root || '打开文件夹'
  heading.oncontextmenu = (e) => {
    e.preventDefault()
    if (root)
      fileActions(
        { file: root, folder: true, dir: root, name: basename(root) },
        root,
        e.clientX,
        e.clientY,
      )
  }
  if (root) dragTarget(heading, root)
  else heading.ondrop = heading.ondragover = heading.ondragleave = null
  const watching = new Set<string>()
  const watch = () => call('watchTree', Array.from(watching))
  const collapse = (dir: string) => {
    for (const p of watching) if (within(p, dir)) watching.delete(p)
    watch()
  }
  async function load(dir: string, parent: HTMLElement) {
    const data: Item[] = dir
      ? await call('list', {
          dir,
          query,
          recursive,
          sort: settings.order,
          desc: settings.descending,
          group: settings.group,
          previews: articles,
          hidden: settings.showHidden,
          others: settings.showOther && !articles,
        })
      : [...locations(), ...storedPaths('recent')]
          .filter((f) =>
            basename(f).toLowerCase().includes(query.toLowerCase()),
          )
          .map((file) => ({
            file,
            name: basename(file),
            dir: '',
            folder: locations().includes(file),
          }))
    if (id !== generation) return
    if (dir) watching.add(dir)
    const part = document.createDocumentFragment()
    const tasks: Promise<void>[] = []
    let lastGroup = ''
    for (const item of data) {
      const { name, file, folder } = item
      if (recursive && item.dir) watching.add(item.dir)
      if (articles && settings.group && item.dir !== lastGroup) {
        const h = node(
          'div',
          'treeGroup',
          item.dir === root
            ? basename(root)
            : item.relative!.slice(0, -name.length - 1),
        )
        h.title = item.dir
        part.append(h)
        lastGroup = item.dir
      }
      const row = node(
        'button',
        'entry' +
          (file === activeFile ? ' current' : '') +
          (articles && !folder ? ' articleItem' : ''),
      )
      row.title = file
      row.dataset.file = file
      row.draggable = !!root
      row.ondragstart = (e) => {
        if (!e.dataTransfer) return
        e.dataTransfer.effectAllowed = 'copyMove'
        e.dataTransfer.setData('text/x-typemd', file)
        dragged = item
      }
      row.ondragend = () => {
        dragged = undefined
        document
          .querySelectorAll('.dropTarget')
          .forEach((el) => el.classList.remove('dropTarget'))
      }
      row.oncontextmenu = (e) => {
        e.preventDefault()
        fileActions(item, root, e.clientX, e.clientY)
      }
      row.onkeydown = (e) => {
        if (e.key === 'F2' && root) {
          e.preventDefault()
          emit('modify', { ...item, kind: 'rename' })
        }
        if (e.key === 'Delete' && root) {
          e.preventDefault()
          emit('modify', { ...item, kind: 'trash' })
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          const visible = Array.from(
            panel.querySelectorAll<HTMLButtonElement>('.entry'),
          ).filter((x) => !x.closest('[hidden]'))
          visible[
            visible.indexOf(row as HTMLButtonElement) +
              (e.key === 'ArrowDown' ? 1 : -1)
          ]?.focus()
        }
        if (
          folder &&
          root &&
          ((e.key === 'ArrowRight' && !expanded.has(file)) ||
            (e.key === 'ArrowLeft' && expanded.has(file)))
        ) {
          e.preventDefault()
          row.click()
        }
      }
      if (!articles || folder)
        row.append(
          icon(
            folder
              ? root
                ? expanded.has(file)
                  ? 'down'
                  : 'right'
                : 'folder'
              : 'file',
            15,
          ),
        )
      const label = node('span', 'entryName', name)
      row.append(label)
      if (articles && !folder) {
        if (item.preview)
          row.append(node('small', 'articlePreview', item.preview))
        if (item.modified)
          row.append(
            node(
              'small',
              'articleDate',
              new Date(item.modified).toLocaleString('zh-CN', {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              }),
            ),
          )
      }
      if (!root && storedPaths('pins').includes(file))
        row.append(icon('pin', 13))
      part.append(row)
      if (folder && root) {
        const sub = node('div', 'branch')
        sub.hidden = !expanded.has(file)
        part.append(sub)
        dragTarget(row, file)
        const open = () =>
          load(file, sub).catch((e) => {
            sub.textContent = '无法读取文件夹'
            notice(e)
          })
        row.onclick = () => {
          sub.hidden = !sub.hidden
          row.firstChild?.replaceWith(icon(sub.hidden ? 'right' : 'down', 15))
          if (sub.hidden) {
            expanded.delete(file)
            collapse(file)
          } else {
            expanded.add(file)
            open().then(watch)
          }
        }
        if (!sub.hidden) tasks.push(open())
      } else
        row.onclick = (e) =>
          !isDocument(file)
            ? call('show', file).catch(notice)
            : e.ctrlKey || e.metaKey
              ? call('window', file)
              : emit('open', file)
    }
    if (!data.length)
      part.append(
        node('p', 'empty', dir ? '没有匹配的文档' : '打开文件夹后浏览本地文档'),
      )
    await Promise.all(tasks)
    if (generation === id) parent.replaceChildren(part)
  }
  await load(root, panel)
  if (generation === id) await watch()
}
