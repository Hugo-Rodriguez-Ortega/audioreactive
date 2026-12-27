import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import ts from 'typescript'
import { EN } from './en'

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(
  (f) => /\.tsx?$/.test(f) && !/\.test\.|^i18n/.test(f),
)

/** Every literal passed to `t` in the app. */
const used = new Set<string>()
for (const f of files) {
  const source = ts.createSourceFile(f, readFileSync(`src/${f}`, 'utf8'), ts.ScriptTarget.Latest, true)
  const walk = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 't') {
      const [first] = node.arguments
      if (first && ts.isStringLiteralLike(first)) used.add(first.text)
    }
    ts.forEachChild(node, walk)
  }
  walk(source)
}

describe('english', () => {
  it('has every string the interface asks for', () => {
    expect(used.size).toBeGreaterThan(500)
    expect([...used].filter((s) => !(s in EN))).toEqual([])
  })

  it('keeps the same placeholders', () => {
    const holes = (s: string) => [...new Set(s.match(/\{\d\}/g) ?? [])].sort()
    for (const [es, en] of Object.entries(EN)) expect(holes(en), es).toEqual(holes(es))
  })
})
