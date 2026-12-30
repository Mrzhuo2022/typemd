import { mac, node, modal, stored } from './shared'
const alternates: Record<string, string> = {
  quick: 'Ctrl+Shift+O',
  folder: 'Ctrl+Alt+Shift+O',
  table: 'Ctrl+Alt+T',
  fence: 'Ctrl+Alt+C',
  formula: 'Ctrl+Alt+B',
  quote: 'Ctrl+Alt+Q',
  ol: 'Ctrl+Alt+O',
  ul: 'Ctrl+Alt+U',
  strike: 'Control+Shift+`',
  image: 'Ctrl+Control+I',
  outline: 'Ctrl+Control+1',
  articles: 'Ctrl+Control+2',
  files: 'Ctrl+Control+3',
  full: 'Ctrl+Alt+F',
  next: 'Ctrl+G',
  prev: 'Ctrl+Shift+G',
  goto: 'Ctrl+Alt+G',
  switchWindow: 'Ctrl+`',
  previousWindow: 'Control+Shift+Tab',
}
const fixed = new Set([
  'copy',
  'cut',
  'paste',
  'pasteAndMatchStyle',
  'selectAll',
  'undo',
  'redo',
])
export function hot(s: string) {
  return mac
    ? s
        .replace('Ctrl', '⌘')
        .replace('Control', '⌃')
        .replace('Shift', '⇧')
        .replace('Alt', '⌥')
        .replaceAll('+', '')
    : s
}
export function chord(e: KeyboardEvent) {
  const key = e.code.startsWith('Key')
    ? e.code.slice(3)
    : e.code.startsWith('Digit')
      ? e.code.slice(5)
      : {
          BracketLeft: '[',
          BracketRight: ']',
          Backquote: '`',
          Slash: '/',
          Equal: '=',
          Minus: '-',
          Backslash: '\\',
          Comma: ',',
          Period: '.',
          Semicolon: ';',
          Quote: "'",
          Space: 'Space',
        }[e.code] || e.key
  return (
    ((mac ? e.metaKey : e.ctrlKey) ? 'Ctrl+' : '') +
    (mac && e.ctrlKey ? 'Control+' : '') +
    (e.altKey ? 'Alt+' : '') +
    (e.shiftKey ? 'Shift+' : '') +
    key
  )
}
export function keymapFor(menus: Record<string, string[][]>) {
  const entries = Object.entries(menus).flatMap(([group, list]) =>
    list
      .filter(([id]) => id && id !== 'recent')
      .map((item) => {
        const [id, name, shortcut = ''] = item
        const base =
          mac && Object.hasOwn(alternates, id) ? alternates[id] : shortcut
        return { id, name, group, item, base }
      }),
  )
  const labels = new Map<string, string>()
  const shortcuts = new Map<string, string>()
  const oldKeys = new Set<string>()
  const read = (): Record<string, string> => stored('bindings', {})
  function apply() {
    const map = read()
    shortcuts.clear()
    oldKeys.clear()
    for (const { id, item, name, base } of entries) {
      const key = fixed.has(id) ? base : (map[id] ?? base)
      item[2] = key
      if (key) shortcuts.set(key.toLowerCase(), id)
      if (key !== base && base) oldKeys.add(base.toLowerCase())
      labels.set(id, name + (key ? '  ' + hot(key) : ''))
    }
    for (const b of document.querySelectorAll<HTMLElement>('[data-keylabel]')) {
      b.title = labels.get(b.dataset.action!) || ''
      b.setAttribute('aria-label', b.title)
    }
  }
  apply()
  window.addEventListener('storage', (e) => {
    if (e.key === 'bindings') apply()
  })
  function showKeys() {
    const dialog = modal('快捷键一览')
    const filter = document.createElement('input')
    filter.placeholder = '搜索命令或快捷键'
    filter.setAttribute('aria-label', filter.placeholder)
    const body = node('div', 'keyRows')
    const info = node('p', 'keyHint')
    info.setAttribute('role', 'status')
    const hint = '点击右侧快捷键进行修改。按 Delete 清除绑定，Esc 取消录入。'
    const instruction = () => {
      info.textContent = hint
      info.classList.remove('conflict')
    }
    instruction()
    let stop: (() => void) | undefined
    const redraw = () => {
      stop?.()
      body.replaceChildren()
      let group = ''
      const term = filter.value.toLowerCase().replace(/\s+/g, '')
      for (const { id, name, item, group: section, base } of entries) {
        const key = item[2]
        if (
          ![name, section, id, key, hot(key)].some((x) =>
            x.toLowerCase().replace(/\s+/g, '').includes(term),
          )
        )
          continue
        if (group !== section) {
          group = section
          body.append(node('h4', '', section))
        }
        const row = node('div', 'keyRow')
        row.dataset.keyId = id
        row.append(node('span', '', name))
        const restore = node('button', 'keyReset', '恢复')
        const button = node(
          'button',
          'keyRecord',
          key ? hot(key) : '未设置',
        ) as HTMLButtonElement
        button.setAttribute('aria-label', '设置' + name + '快捷键')
        function assign(value: string) {
          const owner = shortcuts.get(value.toLowerCase())
          if (owner && owner !== id) {
            info.textContent =
              hot(value) +
              ' 已用于「' +
              entries.find((x) => x.id === owner)?.name +
              '」，请先清除原绑定。'
            info.classList.add('conflict')
            return
          }
          const map = read()
          if (value === base) delete map[id]
          else map[id] = value
          localStorage.bindings = JSON.stringify(map)
          apply()
          const y = body.scrollTop
          redraw()
          body.scrollTop = y
          instruction()
          body
            .querySelector<HTMLButtonElement>(
              '[data-key-id="' + id + '"] .keyRecord',
            )
            ?.focus({ preventScroll: true })
        }
        if (key !== base) row.append(restore)
        restore.onclick = () => assign(base)
        button.disabled = fixed.has(id)
        if (button.disabled) button.title = '沿用系统编辑快捷键'
        if (!key) button.classList.add('unassigned')
        button.onclick = () => {
          stop?.()
          button.focus()
          button.textContent = '请按键…'
          button.classList.add('recording')
          stop = () => {
            button.classList.remove('recording')
            button.textContent = key ? hot(key) : '未设置'
            button.onkeydown = button.onblur = null
            stop = undefined
            instruction()
          }
          button.onblur = stop
          button.onkeydown = (e) => {
            if (e.isComposing || (e.key === 'Tab' && !e.ctrlKey && !e.metaKey))
              return
            e.preventDefault()
            e.stopPropagation()
            if (e.key === 'Escape') {
              stop?.()
              return
            }
            if (
              ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'].includes(e.key) ||
              e.repeat
            )
              return
            const key = chord(e)
            if (['Backspace', 'Delete'].includes(key)) return assign('')
            if (
              (!e.ctrlKey &&
                !e.altKey &&
                !(mac && e.metaKey) &&
                !/^F\d+$/.test(e.key)) ||
              ['F10', 'Alt+F4', 'Ctrl+Enter', 'Ctrl+Shift+Backspace'].includes(
                key,
              ) ||
              e.getModifierState('AltGraph')
            ) {
              info.textContent =
                '请使用带修饰键的组合或功能键，避开菜单、表格和系统保留键。'
              info.classList.add('conflict')
              return
            }
            assign(key)
          }
        }
        row.append(button)
        body.append(row)
      }
      if (!group) body.append(node('p', 'empty', '没有匹配的命令'))
    }
    filter.oninput = () => {
      body.scrollTop = 0
      redraw()
    }
    dialog.append(filter, body, info)
    redraw()
    filter.focus()
  }
  return { shortcuts, labels, oldKeys, showKeys }
}
