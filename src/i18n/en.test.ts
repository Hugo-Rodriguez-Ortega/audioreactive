import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import ts from 'typescript'
import { EN } from './en'

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(
  (f) => /\.tsx?$/.test(f) && !/\.test\.|^i18n/.test(f),
)

/** The same in both languages. */
const NEUTRAL = /^(SVG|AUDIO|BPM|ms|dB|fps|English|Español|Language \/ Idioma)$/

/** Every literal passed to `t` in the app. */
const used = new Set<string>()
/** Texts shown as they are: the names of the controls and the text in the markup. */
const bare: string[] = []
for (const f of files) {
  const source = ts.createSourceFile(f, readFileSync(`src/${f}`, 'utf8'), ts.ScriptTarget.Latest, true)
  const walk = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 't') {
      const [first] = node.arguments
      if (first && ts.isStringLiteralLike(first)) used.add(first.text)
      return node.arguments.forEach(walk)
    }
    const shown = (n: ts.Node): ts.Node[] => (ts.isArrayLiteralExpression(n) ? [...n.elements] : [n])
    const texts =
      ts.isCallExpression(node) && /[pP]aram$/.test(node.expression.getText(source))
        ? node.arguments.slice(1).flatMap(shown)
        : ts.isJsxText(node)
          ? [node]
          : ts.isJsxAttribute(node) && /^(title|label|placeholder|aria-label)$/.test(node.name.getText(source))
            ? [node.initializer]
            : []
    for (const n of texts)
      if (n && (ts.isStringLiteralLike(n) || ts.isJsxText(n)) && /\p{L}{2}/u.test(n.text) && !NEUTRAL.test(n.text.trim()))
        bare.push(`${f}: ${n.text.trim()}`)
    ts.forEachChild(node, walk)
  }
  walk(source)
}

describe('english', () => {
  it('has every string the interface asks for', () => {
    expect(used.size).toBeGreaterThan(500)
    expect([...used].filter((s) => !(s in EN))).toEqual([])
  })

  it('has no text left out of `t`', () => expect(bare).toEqual([]))

  // Long sentences are written in pieces: without the space, two words stick together.
  it('keeps the spaces at the ends', () => {
    const ends = (s: string) => [/^\s/.test(s), /\s$/.test(s)]
    for (const [es, en] of Object.entries(EN)) expect(ends(en), es).toEqual(ends(es))
  })

  it('keeps the same placeholders', () => {
    const holes = (s: string) => [...new Set(s.match(/\{\d\}/g) ?? [])].sort()
    for (const [es, en] of Object.entries(EN)) expect(holes(en), es).toEqual(holes(es))
  })
})
