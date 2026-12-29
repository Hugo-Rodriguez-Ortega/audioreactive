import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

/**
 * The packaged app's servers. Projects belong to the address, port included: on
 * another port, or showing another program's page, they look lost.
 */
const root = resolve(import.meta.dirname, '../scripts/paquete')
let app = ''
const running: ChildProcess[] = []
const others: Server[] = []

beforeAll(() => {
  app = mkdtempSync(join(tmpdir(), 'ar-launcher-'))
  writeFileSync(join(app, 'index.html'), 'app')
})
afterAll(() => rmSync(app, { recursive: true, force: true }))

const stop = (p: ChildProcess) =>
  new Promise<void>((done) => {
    if (p.exitCode !== null || p.signalCode !== null) return done()
    p.once('exit', () => done())
    p.kill('SIGINT')
  })
afterEach(async () => {
  await Promise.all(running.splice(0).map(stop))
  for (const s of others.splice(0)) s.close()
})

const listen = (host: string, port = 0) =>
  new Promise<number>((done, fail) => {
    const s = createServer((_, res) => res.end('other'))
    others.push(s)
    s.once('error', fail)
    s.listen(port, host, () => done((s.address() as AddressInfo).port))
  })
const freePort = async () => {
  const port = await listen('127.0.0.1')
  await new Promise((done) => others.pop()!.close(done))
  return port
}

/** Starts a server and waits for its address, or for it to give up. */
const start = (command: string, file: string, port: number) =>
  new Promise<{ process: ChildProcess; output: string; code: number | null }>((done) => {
    const p = spawn(command, [join(root, file), app, String(port)])
    running.push(p)
    let output = ''
    const read = (d: Buffer) => {
      output += d
      if (/^http.*\n/m.test(output)) done({ process: p, output, code: null })
    }
    p.stdout.on('data', read)
    p.stderr.on('data', read)
    p.on('close', (code) => done({ process: p, output, code }))
  })

describe.each([
  ['python3', 'servidor.py'],
  ['node', 'servidor.mjs'],
])('%s %s', { timeout: 30_000 }, (command, file) => {
  it('keeps its port when reopened straight away', async () => {
    const port = await freePort()
    const url = `http://localhost:${port}`
    const first = await start(command, file, port)
    expect(first.output.trim()).toBe(url)
    expect(await (await fetch(url)).text()).toBe('app')
    await stop(first.process)
    expect((await start(command, file, port)).output.trim()).toBe(url)
  })

  it.each(['127.0.0.1', '::1', '::', '0.0.0.0'])('says so when another program holds the port on %s', async (host) => {
    const port = await listen(host)
    const { output, code } = await start(command, file, port)
    expect(code).toBe(1)
    expect(output).toContain(`port ${port}`)
    expect(output).not.toMatch(/^http/m)
  })

  it('survives a malformed address', async () => {
    const port = await freePort()
    await start(command, file, port)
    expect((await fetch(`http://127.0.0.1:${port}/%ZZ`)).status).toBe(404)
    expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(200)
  })
})
