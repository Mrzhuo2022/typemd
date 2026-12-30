import { call } from './shared'
// A group of visible copies of the same local image shares one resource.
// Retire its URL when the last user leaves, including during resolution.
const previews = new Map<string, { users: number; url: Promise<string> }>()
const cleanup = new WeakMap<HTMLElement, () => void>()
export function releasePreview(el: HTMLElement) {
  cleanup.get(el)?.()
}
export async function previewURL(
  el: HTMLElement,
  dir: string,
  url: string,
  root: string,
) {
  releasePreview(el)
  const path = { dir, url, root },
    key = JSON.stringify(path)
  let entry = previews.get(key)
  if (!entry) {
    entry = { users: 0, url: call('previewImage', path) }
    previews.set(key, entry)
  }
  const item = entry
  item.users++
  const release = () => {
    cleanup.delete(el)
    if (--item.users === 0) {
      previews.delete(key)
      item.url.then((id) => call('releaseImage', id)).catch(() => {})
    }
  }
  cleanup.set(el, release)
  try {
    const src = await item.url
    if (cleanup.get(el) === release) return src
  } catch (error) {
    if (cleanup.get(el) === release) {
      release()
      throw error
    }
  }
}
