import mermaid from 'mermaid'
import clean from 'dompurify'
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  theme: 'neutral',
  suppressErrorRendering: true,
  maxTextSize: 50000,
})
let id = 0
export async function diagram(container: HTMLElement, raw: string) {
  try {
    const { svg } = await mermaid.render('chart' + ++id, raw)
    const fragment = clean.sanitize(svg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      RETURN_DOM_FRAGMENT: true,
      FORBID_TAGS: ['foreignObject', 'a', 'image'],
    })
    container.replaceChildren(fragment!)
  } catch {
    container.textContent = raw
  }
}
