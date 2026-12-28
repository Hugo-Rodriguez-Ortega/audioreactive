/**
 * Runs every browser test and reports at the end, instead of stopping at the
 * first failure. Needs the dev server.
 *
 *   VITE_DEFAULT_LANG=es pnpm dev --port 5199 --strictPort   (they read Spanish)
 *   pnpm test:e2e [port] [name…]
 */
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'

const args = process.argv.slice(2)
const port = args.find((a) => /^\d+$/.test(a)) ?? '5199'
const only = args.filter((a) => !/^\d+$/.test(a))
const tests = readdirSync('tests/e2e')
  .filter((f) => f.endsWith('.mjs'))
  .map((f) => f.slice(0, -4))
  .filter((name) => !only.length || only.includes(name))
  .sort()

const failed = []
for (const name of tests) {
  const run = spawnSync('node', [`tests/e2e/${name}.mjs`, port], { encoding: 'utf8', timeout: 240_000 })
  console.log(`${run.status === 0 ? 'ok  ' : 'FAIL'}  ${name}`)
  if (run.status !== 0) {
    failed.push(name)
    const output = `${run.stdout}${run.stderr}`
    console.log(output.split('\n').filter((l) => l.includes('FAIL')).join('\n'))
    // The tail keeps the stack of a thrown error, which a line filter loses.
    console.log(output.slice(-2000))
  }
}
console.log(`\n${tests.length - failed.length}/${tests.length}${failed.length ? ` · failed: ${failed.join(', ')}` : ''}`)
process.exit(failed.length ? 1 : 0)
