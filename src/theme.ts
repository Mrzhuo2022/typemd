import { call, notice } from './shared'
const live = document.createElement('style')
document.head.append(live)
let active = '',
  serial = 0
let printable = ''

const mappings: Record<string, [string, string]> = {
  '#write': ['.cm-content', ''],
  p: ['.cm-line:not(.fenced,.list,.quote,.h1,.h2,.h3,.h4,.h5,.h6,.gap)', 'p'],
  b: ['.bold', 'strong'],
  strong: ['.bold', 'strong'],
  i: ['.italic', 'em'],
  em: ['.italic', 'em'],
  a: ['.link', 'a'],
  del: ['.strike', 's'],
  s: ['.strike', 's'],
  mark: ['.highlight', 'mark'],
  pre: ['.fenced', 'pre'],
  '.md-fences': ['.fenced', 'pre'],
  code: ['.inlineCode', 'code'],
  blockquote: ['.quote', 'blockquote'],
  li: ['.list', 'li'],
  hr: ['.rule', 'hr'],
  table: ['.tableGrid table', 'table'],
  th: ['.tableGrid th', 'th'],
  td: ['.tableGrid td', 'td'],
  img: ['.image img', 'img'],
  '.md-math-block': ['.math', 'math[display=block]'],
  '.md-toc': ['.toc', 'p'],
}
for (let i = 1; i <= 6; i++) mappings['h' + i] = ['.cm-line.h' + i, 'h' + i]
const aliases = {
  '--bg-color': '--bg',
  '--text-color': '--fg',
  '--side-bar-bg-color': '--panel',
  '--primary-color': '--blue',
  '--active-file-bg-color': '--tint',
  '--monospace': '--mono',
}
const allowed =
  /^(?:color|background-color|font(?:-family|-size|-style|-weight|-variant)?|line-height|letter-spacing|word-spacing|text-(?:align|decoration|transform|indent|shadow)|border(?:-[\w-]+)?|padding(?:-(?:left|right|top|bottom))?|max-width|box-shadow)$/
const allowedVars = new Set([
  ...Object.keys(aliases),
  ...Object.values(aliases),
  '--muted',
  '--strong',
  '--border',
  '--green',
  '--pink',
  '--violet',
  '--code',
  '--mark',
  '--font',
  '--hover',
  '--ui',
])
function compile(raw: string) {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(raw)
  const css: string[] = [],
    print: string[] = []
  // Parse using Chromium's CSSOM. Rebuild known document selectors only; never
  // interpolate selectors, resources or imports into the desktop window.
  for (const rule of sheet.cssRules) {
    if (!(rule instanceof CSSStyleRule)) continue
    for (let sel of rule.selectorText.split(',')) {
      sel = sel.trim().replace(/^(?:(?:html|body|#write)\s+)+/, '')
      const global = sel === 'body' || sel === 'html' || sel === ':root'
      if (!global && !Object.hasOwn(mappings, sel)) continue
      const declarations: string[] = [],
        variables: string[] = []
      for (const prop of Array.from(rule.style)) {
        const value = rule.style.getPropertyValue(prop).trim()
        if (
          !value ||
          /[<>;{}\\]|(?:url|image|attr|paint|expression)\s*\(/i.test(value)
        )
          continue
        if (allowedVars.has(prop)) {
          variables.push(prop + ':' + value)
          if (aliases[prop]) variables.push(aliases[prop] + ':' + value)
        } else if (allowed.test(prop)) {
          if (global) {
            const map = {
              color: '--fg',
              'font-family': '--font',
              'background-color': '--bg',
            }
            if (map[prop]) variables.push(map[prop] + ':' + value)
          }
          declarations.push(prop + ':' + value)
        } else if (prop === 'background' && CSS.supports('color', value))
          declarations.push('background-color:' + value)
      }
      if (variables.length) {
        css.push('body[data-theme]{' + variables.join(';') + '}')
        print.push('article{' + variables.join(';') + '}')
      }
      if (!declarations.length) continue
      const [target, exported] = global ? mappings['#write'] : mappings[sel]
      css.push(
        '#editor:not(.source) ' + target + '{' + declarations.join(';') + '}',
      )
      print.push('article ' + exported + '{' + declarations.join(';') + '}')
    }
  }
  if (!css.length) throw Error('未找到支持的正文样式，请检查 CSS 选择器。')
  return { css: css.join('\n'), print: print.join('\n') }
}
export async function useTheme(key: string, refresh = false) {
  if (key === active && !refresh) return
  const ticket = ++serial
  active = key
  live.textContent = ''
  printable = ''
  if (!key.startsWith('theme/')) return
  try {
    const rules = compile(await call('loadTheme', key.slice(6)))
    if (ticket !== serial) return
    live.textContent = rules.css
    printable = rules.print
  } catch (e) {
    if (ticket === serial) notice(e)
  }
}
export function exportStyles(enabled: boolean) {
  if (!enabled) return ''
  const body = getComputedStyle(document.body),
    // Skia cannot embed PingFang SC in a PDF and drops the text instead, so
    // the exported document asks for Heiti SC, which macOS resolves Chinese
    // text to. Stacks without PingFang SC are left alone.
    font = body.getPropertyValue('--font').replace(/PingFang SC/g, 'Heiti SC')
  const style = (prop: string) => body.getPropertyValue(prop)
  return (
    'body,article{color:' +
    style('--fg') +
    ';background-color:' +
    style('--bg') +
    ';font-family:' +
    font +
    '}article a{color:' +
    style('--blue') +
    '}article pre, article code, article th, article tr:nth-child(2n){background-color:' +
    style('--code') +
    '}' +
    printable
  )
}
