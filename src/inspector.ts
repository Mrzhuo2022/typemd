import { previewURL, releasePreview } from './preview'
import type { EditorView } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { node, call, emit, ctx, notice, modal } from './shared'
import { linkParts, markdownFor, validURL } from './media'
import { slugger } from './headings'
import { encodePath, imageMeta } from './images'

export function inspectLink(
  view: EditorView,
  at = view.state.selection.main.head,
) {
  const initial = view.state.doc
  const tree = syntaxTree(view.state)
  function find() {
    for (const bias of [1, -1] as const) {
      for (let n = tree.resolve(at, bias); n; n = n.parent!) {
        if (
          ['Link', 'Image', 'HTMLTag', 'HTMLBlock', 'Autolink'].includes(n.name)
        )
          return n
        if (
          n.name === 'URL' &&
          n.parent &&
          !['Image', 'Link', 'LinkReference', 'Autolink'].includes(
            n.parent.name,
          )
        )
          return n
      }
    }
  }
  const n = find()
  if (!n) return false
  const m = linkParts(initial, n, ctx.refs)
  if (!m) return false
  const { from, to } = n
  const dialog = modal(m.image ? '图片设置' : '编辑链接')
  const box = node('div', 'linkForm')
  const row = node('div', 'dialogBar')
  dialog.append(box, row)
  function field(label: string, value: string, placeholder = '') {
    const wrap = node('label', 'linkField', label),
      input = document.createElement('input')
    input.type = 'text'
    input.value = value
    input.placeholder = placeholder
    input.setAttribute('aria-label', label)
    wrap.append(input)
    box.append(wrap)
    return input
  }
  function button(label: string, action: () => void, parent = row) {
    const b = node('button', '', label)
    b.onclick = action
    parent.append(b)
    return b
  }
  const label = field(m.image ? '替代文字' : '显示文字', m.label)
  const url = field(m.image ? '图片路径' : '链接地址', m.url)
  const title = field('标题', m.title, '可选，悬停时显示')
  const warn = node('div', 'linkHint')
  if (m.ref) warn.textContent = '修改后会将此处的引用转为独立链接。'
  box.append(warn)
  function change(text: string) {
    if (view.state.doc !== initial) {
      dialog.close()
      notice('文档已改变，未覆盖当前内容')
      return
    }
    dialog.close()
    view.dispatch({
      changes: { from, to, insert: text },
      selection: { anchor: from + text.length },
      userEvent: 'input.media',
      scrollIntoView: true,
    })
    view.focus()
  }
  if (m.image) {
    const preview = node('div', 'imagePreview')
    const img = new Image()
    const caption = node('small', '', '正在读取…')
    preview.append(img, caption)
    box.prepend(preview)
    const { root } = imageMeta(initial.sliceString(0, 8192))
    dialog.addEventListener('close', () => releasePreview(preview), {
      once: true,
    })
    async function refresh() {
      const src = url.value.trim()
      releasePreview(preview)
      img.removeAttribute('src')
      caption.textContent = '无法预览此路径'
      if (/^https?:/i.test(src)) {
        caption.textContent = '网络图片未加载'
        return
      }
      if (!validURL(src, true)) return
      try {
        const data = /^data:image\//i.test(src)
          ? src
          : await previewURL(preview, ctx.dir, src, root)
        if (
          !data ||
          src !== url.value.trim() ||
          !preview.isConnected ||
          !dialog.open
        )
          return
        img.src = data
        await img.decode()
        caption.textContent =
          img.naturalWidth + ' × ' + img.naturalHeight + ' px'
      } catch {}
    }
    url.onchange = refresh
    refresh()
    const sizing = node('div', 'imageSizing')
    const select = document.createElement('select')
    select.setAttribute('aria-label', '调整方式')
    for (const [key, label] of [
      ['auto', '原始大小'],
      ['zoom', '缩放比例'],
      ['width', '宽度'],
      ['height', '高度'],
    ])
      select.add(new Option(label, key))
    const size = document.createElement('input')
    size.type = 'number'
    size.min = '1'
    size.setAttribute('aria-label', '尺寸')
    const unit = document.createElement('select')
    unit.setAttribute('aria-label', '单位')
    unit.add(new Option('px', 'px'))
    unit.add(new Option('%', '%'))
    select.value = m.width
      ? 'width'
      : m.height
        ? 'height'
        : m.zoom
          ? 'zoom'
          : 'auto'
    const initialValue = m.width || m.height || m.zoom || '100%'
    size.value = String(parseFloat(initialValue))
    unit.value = initialValue.endsWith('%') ? '%' : 'px'
    function adjust(reset = false) {
      const zoom = select.value === 'zoom'
      if (reset) {
        size.value = zoom ? '100' : '320'
        unit.value = zoom ? '%' : 'px'
      }
      unit.disabled = zoom
      size.hidden = unit.hidden = select.value === 'auto'
    }
    adjust()
    select.onchange = () => adjust(true)
    sizing.append(select, size, unit)
    for (const amount of [25, 50, 75, 100])
      button(
        amount + '%',
        () => {
          select.value = amount === 100 ? 'auto' : 'zoom'
          adjust(true)
          size.value = String(amount)
        },
        sizing,
      )
    box.insertBefore(sizing, warn)
    button(
      '本地图片…',
      async () => {
        try {
          const path = await call('image', { dir: ctx.dir, one: true })
          if (path) {
            url.value = encodePath(path)
            refresh()
          }
        } catch (e) {
          warn.textContent = String(e)
        }
      },
      box,
    )
    button('管理图片…', () => {
      dialog.close()
      emit('manageImages', from)
    })
    button('移除图片', () => change(''))
    const save = () => {
      if (!validate()) return
      const mode = select.value
      const number = Number(size.value)
      if (
        mode !== 'auto' &&
        (!Number.isFinite(number) ||
          number < 1 ||
          number > (unit.value === '%' ? 1000 : 99999))
      ) {
        warn.textContent = '请输入有效尺寸'
        size.focus()
        return
      }
      const result = {
        ...m!,
        label: label.value,
        url: url.value.trim(),
        title: title.value,
      }
      if (
        mode === 'auto' ||
        mode !== (m!.width ? 'width' : m!.height ? 'height' : 'zoom') ||
        number + unit.value !== initialValue
      ) {
        Object.assign(result, { zoom: '', width: '', height: '', html: false })
        if (mode !== 'auto') result[mode] = number + unit.value
      }
      change(markdownFor(result))
    }
    button('确定', save).className = 'primary'
  } else {
    if (ctx.headings.length) {
      const select = document.createElement('select')
      select.setAttribute('aria-label', '链接到本文标题')
      select.add(new Option('链接到本文标题…', ''))
      const slug = slugger()
      for (const h of ctx.headings)
        select.add(
          new Option('　'.repeat(h.depth - 1) + h.title, '#' + slug(h.title)),
        )
      select.onchange = () => {
        if (select.value) url.value = select.value
      }
      box.insertBefore(select, warn)
    }
    button('打开链接', () => {
      if (validate()) {
        dialog.close()
        emit('linkTo', url.value.trim())
      }
    })
    button('移除链接', () => change(label.value))
    button('确定', () => {
      if (validate())
        change(
          markdownFor({
            ...m!,
            label: label.value || url.value.trim(),
            url: url.value.trim(),
            title: title.value,
          }),
        )
    }).className = 'primary'
  }
  function validate() {
    if (validURL(url.value.trim(), m!.image)) return true
    warn.textContent = '请输入文件路径或有效的网址'
    url.focus()
    return false
  }
  box.onkeydown = (e) => {
    if (
      e.key === 'Enter' &&
      !e.isComposing &&
      e.target instanceof HTMLInputElement
    ) {
      e.preventDefault()
      row.querySelector<HTMLButtonElement>('.primary')?.click()
    }
  }
  url.focus()
  url.select()
  return true
}
