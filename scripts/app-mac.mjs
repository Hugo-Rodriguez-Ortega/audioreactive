/**
 * Builds the Mac app: release/Audio Reactive-darwin-arm64/Audio Reactive.app
 *
 *   pnpm app:mac                 the app
 *   pnpm app:mac --test          release/test: never shows a window (`pnpm test:app`)
 *   pnpm app:mac --test --dev    the same, with the development hooks (benchmark)
 *
 * Signed ad hoc only: enough for this Mac, not for handing it out.
 */
import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const dev = args.includes('--dev')
const test = args.includes('--test')
const out = resolve(test ? (dev ? 'release/bench' : 'release/test') : 'release')

const models = [
  ...['vocals', 'drums', 'bass', 'other'].map((n) => `stems/${n}.onnx`),
  ...['quantized', 'fp16'].map((n) => `onnx-community/depth-anything-v2-small/onnx/model_${n}.onnx`),
]
const missing = models.filter((m) => !existsSync(join('public/modelos', m)))
if (missing.length) {
  console.error(`Missing models: ${missing.join(', ')}. See docs/SPIKE-STEMS.md and docs/SPIKE-DEPTH-MAP.md.`)
  process.exit(1)
}

const { version, devDependencies } = JSON.parse(readFileSync('package.json', 'utf8'))
const stage = mkdtempSync(join(tmpdir(), 'ar-app-'))
try {
  const mode = dev ? 'development' : 'production'
  execFileSync('node', ['node_modules/vite/bin/vite.js', 'build', '--mode', mode, '--outDir', join(stage, 'app')], {
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: mode },
  })
  cpSync('desktop/main.cjs', join(stage, 'main.cjs'))
  if (test) cpSync('desktop/hidden.cjs', join(stage, 'hidden.cjs'))
  cpSync('LICENSE', join(stage, 'LICENSE.txt'))
  execFileSync('node', ['scripts/notice.mjs', join(stage, 'NOTICE.txt')], { stdio: 'inherit' })
  // `name` decides the folder where the projects live: do not change it.
  writeFileSync(
    join(stage, 'package.json'),
    JSON.stringify({ name: 'audio-reactive', productName: 'Audio Reactive', version, main: test ? 'hidden.cjs' : 'main.cjs' }),
  )
  mkdirSync(out, { recursive: true })
  // The benchmark serves the very same build to Chrome.
  if (dev) cpSync(join(stage, 'app'), join(out, 'web'), { recursive: true })
  const [folder] = await packager({
    dir: stage,
    out,
    overwrite: true,
    quiet: true,
    platform: 'darwin',
    arch: 'arm64',
    electronVersion: devDependencies.electron,
    appBundleId: `com.hugorodriguezortega.audioreactive${test ? '.test' : ''}`,
    appCategoryType: 'public.app-category.graphics-design',
    asar: true,
    prune: false,
    extendInfo: {
      // No Dock icon and no way to take the focus.
      ...(test && { LSBackgroundOnly: true }),
      NSMicrophoneUsageDescription: 'To make the visuals react to a microphone or an audio interface.',
      NSCameraUsageDescription: 'To use a camera as a layer.',
      NSAudioCaptureUsageDescription: 'To make the visuals react to the sound of this Mac.',
      NSScreenCaptureUsageDescription: 'To make the visuals react to the sound of this Mac.',
    },
  })
  const bundle = join(folder, 'Audio Reactive.app')
  // Apple Silicon refuses to open a bundle whose signature no longer matches.
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' })
  console.log(bundle)
} finally {
  rmSync(stage, { recursive: true, force: true })
}
