import type { Footnote } from './notes'
declare global {
  interface Window {
    desktop: {
      platform: string
      invoke: (cmd: string, data?: unknown) => Promise<any>
      listen: (fn: (name: string, data?: any) => void) => void
      path: (file: File) => string
    }
  }
}
export const $ = (s: string) => document.querySelector<HTMLElement>(s)!
export const mac = window.desktop.platform === 'darwin'
export const call = window.desktop.invoke
export const basename = (f: string) => f.split(/[/\\]/).pop() || f
// Settings and lists are read back while the editor starts. A damaged one
// falls back to its default instead of keeping the window from opening.
export function stored<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback
  } catch {
    return fallback
  }
}
export const ctx = {
  dir: '',
  notes: new Map<string, Footnote>(),
  refs: new Map<string, { url: string; title: string }>(),
  headingRevision: 0,
  headings: [] as { pos: number; depth: number; title: string }[],
  math: {
    labels: new Map<string, string>(),
    numbers: new Map<number, string>(),
  },
  source: false,
  spelling: '',
  alwaysOnTop: false,
  focus: false,
  typewriter: false,
}
export function node(tag: string, cls = '', text = '') {
  const n = document.createElement(tag)
  n.className = cls
  n.textContent = text
  return n
}
let timer: number
export function notice(msg: any) {
  const el = $('#notice')
  el.hidden = false
  el.textContent = String(msg?.message || msg).replace(
    /^Error invoking remote method .*?: Error: /,
    '',
  )
  clearTimeout(timer)
  timer = window.setTimeout(() => (el.hidden = true), 3300)
}
export function emit(name: string, data?: any) {
  window.dispatchEvent(new CustomEvent('action', { detail: { name, data } }))
}
export function modal(title: string) {
  const dialog = document.querySelector('dialog')!
  if (dialog.open) dialog.close()
  const head = node('div', 'dialogTitle', title),
    close = node('button', '', '×')
  close.onclick = () => dialog.close()
  head.append(close)
  dialog.replaceChildren(head)
  dialog.showModal()
  return dialog
}
