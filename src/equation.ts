import {
  Math as Equation,
  MathRun,
  MathFraction,
  MathRadical,
  MathSuperScript,
  MathSubScript,
  MathSubSuperScript,
  MathSum,
  MathIntegral,
  type MathComponent,
  type ParagraphChild,
  TextRun,
} from 'docx'

function children(el: Element): MathComponent[] {
  return Array.from(el.children).flatMap(component)
}
// KaTeX wraps a numbered display equation in a one-row table whose last cell
// holds the tag. The body converts like any other equation.
function tagged(el: Element) {
  const cells = el.querySelectorAll(':scope > mtr > mtd')
  if (el.children.length !== 1 || cells.length !== 4) return null
  const text = cells[3].textContent || ''
  if (!text || cells[0].textContent || cells[2].textContent) return null
  return { body: cells[1], text }
}
function component(el: Element): MathComponent[] {
  const [a, b, c] = Array.from(el.children)
  const text = el.textContent || ''
  switch (el.localName) {
    case 'math':
    case 'mrow':
    case 'mstyle':
    case 'mpadded':
      return children(el)
    case 'semantics':
      return component(a)
    case 'mtable': {
      const tag = tagged(el)
      if (!tag) throw Error('Unsupported layout')
      return children(tag.body)
    }
    case 'mo':
    case 'mi':
    case 'mn':
    case 'mtext':
    case 'ms':
      return [new MathRun(text)]
    case 'mspace':
      return [new MathRun(' ')]
    case 'mfrac':
      return [
        new MathFraction({
          numerator: component(a),
          denominator: component(b),
        }),
      ]
    case 'msqrt':
      return [new MathRadical({ children: children(el) })]
    case 'mroot':
      return [new MathRadical({ children: component(a), degree: component(b) })]
    case 'msup':
      return [
        new MathSuperScript({
          children: component(a),
          superScript: component(b),
        }),
      ]
    case 'msub':
      return [
        new MathSubScript({ children: component(a), subScript: component(b) }),
      ]
    case 'munderover':
    case 'msubsup': {
      const scripts = { subScript: component(b), superScript: component(c) }
      if (a.textContent === '∑')
        return [new MathSum({ ...scripts, children: [] })]
      if (a.textContent === '∫')
        return [new MathIntegral({ ...scripts, children: [] })]
      return [new MathSubSuperScript({ children: component(a), ...scripts })]
    }
    default:
      throw Error('Unsupported layout')
  }
}
export function equation(el: Element) {
  const math = el.querySelector('math')
  if (math) {
    try {
      const result = children(math)
      if (result.length) return new Equation({ children: result })
    } catch {}
  }
  // Keep the TeX expression legible and recoverable for unsupported layouts.
  const tex = el.getAttribute('data-tex')
  const delimiter = el.hasAttribute('data-display') ? '$$' : '$'
  return new TextRun({
    text: tex ? delimiter + tex + delimiter : el.textContent || '',
    font: 'Consolas',
  })
}
// A display equation keeps its number as text after the equation.
export function equationLine(el: Element): ParagraphChild[] {
  // KaTeX omits <semantics> once the annotation is gone.
  const table = el.querySelector('math > mtable, math > semantics > mtable')
  const tag = table && tagged(table)
  const node = equation(el)
  return tag && node instanceof Equation
    ? [node, new TextRun({ text: '    ' + tag.text })]
    : [node]
}
