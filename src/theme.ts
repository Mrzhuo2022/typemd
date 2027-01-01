import { call, notice } from './shared'
const live = document.createElement('style')
document.head.append(live)
let active = '',
  serial = 0
let printable = ''

const pLine = '.cm-line:not(.fenced,.list,.quote,.h1,.h2,.h3,.h4,.h5,.h6,.gap)'
// [editor selector, export selector] for single simple selectors.
const mappings: Record<string, [string, string]> = {
  '#write': ['.cm-content', ''],
  p: [pLine, 'p'],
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

// Structural tags that exist in exported HTML but wrap lines differently in
// the editor. Editor chains omit them; export chains keep them.
const structuralExport: Record<string, string> = {
  ul: 'ul',
  ol: 'ol',
  tr: 'tr',
  thead: 'thead',
  tbody: 'tbody',
  '.markdown-body': '',
}

const aliases: Record<string, string> = {
  '--bg-color': '--bg',
  '--text-color': '--fg',
  '--side-bar-bg-color': '--panel',
  '--primary-color': '--blue',
  '--active-file-bg-color': '--tint',
  '--monospace': '--mono',
}
const allowed =
  /^(?:color|background-color|font(?:-family|-size|-style|-weight|-variant)?|font-variant-numeric|line-height|letter-spacing|word-spacing|word-break|overflow-wrap|text-(?:align|decoration|decoration-line|decoration-thickness|underline-offset|transform|indent|shadow)|border(?:-[\w-]+)?|margin-(?:top|bottom)|padding(?:-(?:left|right|top|bottom))?|max-width|box-shadow|list-style-type|list-style-position)$/
const spacingProp =
  /^(?:margin-top|margin-bottom|padding(?:-(?:left|right|top|bottom))?)$/
const customVar = /^--[A-Za-z0-9_-]+$/
// The only functions a value may call. A blacklist of url() and friends let
// image-set("https://…") through, and a custom property carrying it reached
// the page wherever a rule said background: var(--x). Strings are not
// scanned, so a font name with brackets stays allowed.
const safeFunctions = new Set([
  'var',
  'calc',
  'min',
  'max',
  'clamp',
  'rgb',
  'rgba',
  'hsl',
  'hsla',
  'hwb',
  'lab',
  'lch',
  'oklab',
  'oklch',
  'color',
  'color-mix',
  'linear-gradient',
  'radial-gradient',
  'conic-gradient',
  'repeating-linear-gradient',
  'repeating-radial-gradient',
  'repeating-conic-gradient',
  '-webkit-linear-gradient',
  '-webkit-radial-gradient',
  '-webkit-gradient',
])

function safeValue(value: string) {
  if (!value || /[<>;{}\\]/.test(value)) return false
  const bare = value.replace(/"[^"\n]*"|'[^'\n]*'/g, '""')
  for (const m of bare.matchAll(/([A-Za-z-][\w-]*)\s*\(/g))
    if (!safeFunctions.has(m[1].toLowerCase())) return false
  return true
}
function splitList(text: string) {
  const out: string[] = []
  let depth = 0,
    start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    else if (ch === ',' && depth === 0) {
      out.push(text.slice(start, i))
      start = i + 1
    }
  }
  out.push(text.slice(start))
  return out
}

type Compound = { editor: string | null; export: string } | null
function compound(sel: string): Compound {
  if (!sel || sel === '*' || sel.includes('*')) return null
  const m =
    /^(?:([a-zA-Z][\w-]*)|(\.[A-Za-z0-9_-]+))?((?:\:{1,2}[a-zA-Z-]+(?:\([^()]*\))?)*)$/.exec(
      sel,
    )
  if (!m || (!m[1] && !m[2] && !m[3])) return null
  const base = m[1] || m[2] || ''
  if (!base) return null
  if (!Object.hasOwn(mappings, base) && !Object.hasOwn(structuralExport, base))
    return null
  let edPs = '',
    exPs = ''
  const rest = m[3] || ''
  let consumed = 0
  for (const pm of rest.matchAll(/(::?[a-zA-Z-]+)(?:\(([^()]*)\))?/g)) {
    consumed += pm[0].length
    const pseudo = pm[1].toLowerCase(),
      arg = (pm[2] || '').trim()
    if (pseudo === ':hover') {
      edPs += ':hover'
      exPs += ':hover'
    } else if (pseudo === ':first-child' || pseudo === ':last-child') {
      edPs += pseudo
      exPs += pseudo
    } else if (
      pseudo === ':nth-child' &&
      /^(?:odd|even|\d+|\d*n(?:\s*[+-]\s*\d+)?)$/i.test(arg)
    ) {
      edPs += ':nth-child(' + arg + ')'
      exPs += ':nth-child(' + arg + ')'
    } else if (pseudo === '::selection') {
      edPs += '::selection'
      exPs += '::selection'
    } else if (pseudo === '::marker' && base === 'li') exPs += '::marker'
    else if (pseudo === ':link' && base === 'a') exPs += ':link'
    else return null
  }
  if (consumed !== rest.length) return null
  const editorBase = Object.hasOwn(mappings, base) ? mappings[base][0] : null
  const exportBase = Object.hasOwn(structuralExport, base)
    ? structuralExport[base]
    : mappings[base][1]
  return {
    editor: editorBase ? editorBase + edPs : null,
    export: exportBase + exPs,
  }
}

function selectorChains(rawSel: string) {
  const trimmed = rawSel.trim()
  if (
    trimmed === ':root::selection' ||
    trimmed === '::selection' ||
    trimmed === 'body::selection'
  )
    return {
      global: false,
      selection: true,
      editor: '::selection',
      export: '',
    }
  if (
    trimmed === 'body' ||
    trimmed === 'html' ||
    trimmed === ':root' ||
    trimmed === 'html body'
  )
    return { global: true, selection: false, editor: '', export: '' }

  if (trimmed === '#write')
    return {
      global: false,
      selection: false,
      editor: '.cm-content',
      export: '',
    }
  const cleaned = trimmed.replace(/^(?:(?:html|body|#write)\s+)+/, '').trim()
  const tokens = cleaned
    .replace(/\s*>\s*/g, ' > ')
    .split(/\s+/)
    .filter(Boolean)
  const edTokens: string[] = [],
    exTokens: string[] = []
  for (const tok of tokens) {
    if (tok === '>') {
      exTokens.push('>')
      continue
    }
    if (tok === '#write' || tok === 'body' || tok === 'html') continue
    const c = compound(tok)
    if (!c) return null
    if (c.editor) edTokens.push(c.editor)
    if (c.export) exTokens.push(c.export)
  }
  // Exported DOM is a real tree, so child combinators are kept verbatim.
  // The editor uses flat line DOM, so editor chains match descendants.
  const exClean: string[] = []
  for (const t of exTokens) {
    if (t === '>' && (!exClean.length || exClean.at(-1) === '>')) continue
    exClean.push(t)
  }
  if (exClean.at(-1) === '>') exClean.pop()
  return {
    global: false,
    selection: false,
    editor: edTokens.length ? edTokens.join(' ') : null,
    export: exClean.length ? exClean.join(' ') : '',
  }
}

// CSSOM getPropertyValue on a longhand returns '' for shorthands containing
// var(). Read serialized declarations instead, splitting outside parens/quotes.
function ruleDeclarations(rule: CSSStyleRule): [string, string][] {
  const text = rule.cssText,
    body = text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'))
  const chunks: string[] = []
  let depth = 0,
    quote = '',
    start = 0
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (quote) {
      if (ch === quote && body[i - 1] !== '\\') quote = ''
      continue
    }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    else if (ch === ';' && depth === 0) {
      chunks.push(body.slice(start, i))
      start = i + 1
    }
  }
  chunks.push(body.slice(start))
  const out: [string, string][] = []
  for (const chunk of chunks) {
    const idx = chunk.indexOf(':')
    if (idx < 1) continue
    const rawProp = chunk.slice(0, idx).trim()
    if (!/^(--[A-Za-z0-9_-]+|[A-Za-z-]+)$/.test(rawProp)) continue
    const prop = rawProp.startsWith('--') ? rawProp : rawProp.toLowerCase()
    const value = chunk
      .slice(idx + 1)
      .replace(/\s*!important\s*$/i, '')
      .trim()
    out.push([prop, value])
  }
  return out
}

function compile(raw: string) {
  const sheet = new CSSStyleSheet()
  // replaceSync rejects stylesheets containing @import. Remote imports are
  // not allowed anyway, so strip them before parsing the rest of the theme.
  sheet.replaceSync(raw.replace(/@import\b[^;]*;/gi, ''))
  const css: string[] = [],
    print: string[] = []
  // Parse using Chromium's CSSOM. Rebuild whitelisted document selectors only;
  // raw selectors, resources, imports and layout rules never enter the window.
  for (const rule of sheet.cssRules) {
    if (!(rule instanceof CSSStyleRule)) continue
    for (const rawSel of splitList(rule.selectorText)) {
      const chains = selectorChains(rawSel.trim())
      if (!chains) continue
      const declarations: string[] = [],
        variables: string[] = []
      for (const [prop, value] of ruleDeclarations(rule)) {
        if (!safeValue(value)) continue
        if (customVar.test(prop)) {
          variables.push(prop + ':' + value)
          if (aliases[prop]) variables.push(aliases[prop] + ':' + value)
        } else if (allowed.test(prop)) {
          if (spacingProp.test(prop) && /(?:^|\s)-\d/.test(value)) continue
          if (chains.global) {
            const map: Record<string, string> = {
              color: '--fg',
              'font-family': '--font',
              'background-color': '--bg',
            }
            if (map[prop]) variables.push(map[prop] + ':' + value)
          }
          if (
            !chains.selection ||
            prop === 'color' ||
            prop === 'background-color'
          )
            declarations.push(prop + ':' + value)
        } else if (prop === 'background') {
          if (
            CSS.supports('color', value) ||
            (/^(?:repeating-)?(?:linear|radial)-gradient\(/i.test(value) &&
              !/url\s*\(/i.test(value))
          )
            declarations.push('background:' + value)
        }
      }
      if (variables.length) {
        css.push('body[data-theme]{' + variables.join(';') + '}')
        print.push('article{' + variables.join(';') + '}')
      }
      if (!declarations.length) continue
      if (chains.selection) {
        css.push(
          '#editor:not(.source) ::selection{' + declarations.join(';') + '}',
        )
        print.push('article ::selection{' + declarations.join(';') + '}')
        continue
      }
      if (chains.global) {
        css.push(
          '#editor:not(.source) .cm-content{' + declarations.join(';') + '}',
        )
        print.push('article{' + declarations.join(';') + '}')
        continue
      }
      if (chains.editor)
        css.push(
          '#editor:not(.source) ' +
            chains.editor +
            '{' +
            declarations.join(';') +
            '}',
        )
      if (chains.export || rawSel.trim() === '#write')
        print.push(
          'article' +
            (chains.export ? ' ' + chains.export : '') +
            '{' +
            declarations.join(';') +
            '}',
        )
    }
  }
  if (!css.length && !print.length)
    throw Error('未找到支持的正文样式，请检查 CSS 选择器。')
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
