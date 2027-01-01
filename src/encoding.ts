import { modal, node } from './shared'
export type Sample = { name: string; sample: string }
// Ask which encoding a file uses. Each choice shows text decoded with it, so
// the reader confirms with their own eyes instead of trusting a guess.
export function chooseEncoding(
  samples: Sample[],
  current = '',
  keepEncoding = false,
) {
  return new Promise<string | null>((resolve) => {
    const dialog = modal('选择文件编码')
    const list = node('div', 'encodingList')
    dialog.append(
      node(
        'p',
        'encodingHint',
        keepEncoding
          ? '文件不是 UTF-8 编码。请选择能正确显示文字的一项，保存时保留该编码。'
          : '文件不是 UTF-8 编码。请选择能正确显示文字的一项，保存时将转换为 UTF-8。',
      ),
      list,
    )
    let chosen: string | null = null
    // The caller holds the document switch lock until this settles, so it
    // settles when the reader decides. The browser dispatches the close
    // event tens of milliseconds after the dialog is gone, by which time a
    // later prompt may be showing in the same element and would mistake
    // that event for its own: a close only counts while the dialog is shut.
    const done = () => {
      dialog.removeEventListener('cancel', done)
      dialog.removeEventListener('close', shut)
      resolve(chosen)
    }
    const shut = () => {
      if (!dialog.open) done()
    }
    for (const { name, sample } of samples) {
      const row = node('button', 'encodingRow')
      row.dataset.encoding = name
      row.setAttribute('aria-pressed', String(name === current))
      row.append(
        node('span', 'encodingName', name),
        node('span', 'encodingSample', sample || '（没有可显示的文字）'),
      )
      row.onclick = () => {
        chosen = name
        done()
        dialog.close()
      }
      list.append(row)
    }
    // Escape cancels before the dialog hides.
    dialog.addEventListener('cancel', done)
    dialog.addEventListener('close', shut)
    const first =
      (current && list.querySelector<HTMLElement>('[aria-pressed="true"]')) ||
      (list.firstElementChild as HTMLElement | null) ||
      dialog.querySelector<HTMLElement>('button')
    first?.focus()
  })
}
