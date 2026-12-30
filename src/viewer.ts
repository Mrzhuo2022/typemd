import { node, modal } from './shared'
import type { EditorView } from '@codemirror/view'

// Full-size view of a rendered image. Clicking the picture toggles between
// fitting the window and actual pixels.
export function viewImage(
  source: HTMLImageElement,
  view: EditorView,
  edit: () => void,
  caption = '',
) {
  const dialog = modal(caption ? '图片 · ' + caption : '图片')
  const box = node('div', 'lightbox'),
    stage = node('div', 'lightboxStage'),
    bar = node('div', 'lightboxBar'),
    toggle = node('button', '', '实际大小') as HTMLButtonElement,
    editButton = node('button', '', '编辑图片') as HTMLButtonElement
  const img = source.cloneNode() as HTMLImageElement
  img.removeAttribute('style')
  img.alt = caption || '图片'
  img.draggable = false
  const size = source.naturalWidth
    ? source.naturalWidth + ' × ' + source.naturalHeight + ' · '
    : ''
  const actual = (on: boolean) => {
    stage.classList.toggle('actual', on)
    toggle.textContent = on ? '适应窗口' : '实际大小'
    img.title = toggle.textContent
    stage.scrollTop = stage.scrollLeft = 0
  }
  img.onclick = () => actual(!stage.classList.contains('actual'))
  toggle.onclick = () => actual(!stage.classList.contains('actual'))
  editButton.onclick = () => {
    dialog.close()
    edit()
  }
  // The area around the picture closes the viewer.
  stage.onclick = (e) => {
    if (e.target === stage) dialog.close()
  }
  bar.append(
    toggle,
    editButton,
    node('span', 'lightboxHint', size + '点击图片切换大小，Esc 关闭'),
  )
  stage.append(img)
  box.append(stage, bar)
  dialog.append(box)
  stage.tabIndex = 0
  dialog.addEventListener('close', () => view.focus(), { once: true })
  stage.focus()
}
