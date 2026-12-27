/**
 * Writes the third-party notices that travel with the package.
 *
 *   node scripts/notice.mjs <out-file>
 */
import { execSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const out = process.argv[2]
if (!out) throw new Error('Usage: node scripts/notice.mjs <out-file>')

const licenseText = (dir) => {
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f))
  return file ? readFileSync(join(dir, file), 'utf8').trim() : ''
}

const packages = Object.values(
  JSON.parse(execSync('pnpm licenses list --prod --json', { encoding: 'utf8' })),
)
  .flat()
  .map((p) => ({ ...p, dir: p.paths[0] }))
// The fonts are build-time dependencies, but their files ship inside the app.
for (const scope of ['@fontsource', '@fontsource-variable']) {
  for (const name of readdirSync(join('node_modules', scope))) {
    const dir = join('node_modules', scope, name)
    const meta = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    packages.push({ name: meta.name, versions: [meta.version], license: meta.license, dir })
  }
}

const models = `MODELS

Stem separation (stems/*.onnx): KUIELab MDX-Net, by Minseok Kim, Woosung Choi and
others. Licence CC BY 4.0. https://doi.org/10.5281/zenodo.5786495
Converted to ONNX for use in the browser.

Depth maps: Depth Anything V2 Small. Licence Apache-2.0.
https://huggingface.co/onnx-community/depth-anything-v2-small
`

const sections = packages
  .sort((a, b) => a.name.localeCompare(b.name))
  .map((p) => {
    const text = existsSync(p.dir) ? licenseText(p.dir) : ''
    return `${'-'.repeat(72)}\n${p.name} ${p.versions.join(', ')} — ${p.license}\n\n${text}`.trim()
  })

writeFileSync(out, `THIRD-PARTY NOTICES\n\n${models}\n${sections.join('\n\n')}\n`)
console.log(`${out}: ${packages.length} packages`)
