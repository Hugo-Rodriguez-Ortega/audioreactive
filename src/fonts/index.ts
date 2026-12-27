import { t } from '../i18n'
import type { ProjectFont } from '../store/tree'

/**
 * The fonts: the ones that ship with the application and the ones installed on
 * the machine.
 *
 * The problem this file solves is not showing a list of names, it is that **a
 * project looks the same tomorrow and on another computer**. Storing "Helvetica"
 * and trusting it to exist when opening breaks the one rule the rest of the
 * engine has never broken (opening a saved project cannot change how it looks)
 * and, worse, breaks the export: two machines would give two files.
 *
 * Hence the two halves:
 *
 * - **Factory**: five free fonts (SIL OFL 1.1, redistributable) that travel
 *   inside the application. They do not have to be embedded in every project:
 *   the program carries them, so noting which one is enough.
 * - **System**: the ones installed on the machine, read with the Local Font
 *   Access API. As soon as one is chosen **its bytes are copied into the
 *   project** (`embedded: true`), and from then on the project no longer depends
 *   on the font still being installed, nor on this machine, nor on this browser.
 *
 * Neither of the two is resolved by its real name. The `family` registered in
 * the document is `ar-<id>`, an invented and unique name: if we registered
 * "Inter" and the machine also had an Inter installed, which of the two wins
 * would be the browser's call, and the same project would look different
 * depending on what each person has installed — which is exactly the failure
 * this is all about.
 */

import antonExtUrl from '../assets/fonts/Anton-latin-ext.woff2?url'
import antonUrl from '../assets/fonts/Anton-latin.woff2?url'
import interExtUrl from '../assets/fonts/Inter-latin-ext.woff2?url'
import interUrl from '../assets/fonts/Inter-latin.woff2?url'
import jetbrainsExtUrl from '../assets/fonts/JetBrainsMono-latin-ext.woff2?url'
import jetbrainsUrl from '../assets/fonts/JetBrainsMono-latin.woff2?url'
import playfairExtUrl from '../assets/fonts/PlayfairDisplay-latin-ext.woff2?url'
import playfairUrl from '../assets/fonts/PlayfairDisplay-latin.woff2?url'
import spaceExtUrl from '../assets/fonts/SpaceGrotesk-latin-ext.woff2?url'
import spaceUrl from '../assets/fonts/SpaceGrotesk-latin.woff2?url'

/**
 * The two CHUNKS each factory font comes split into.
 *
 * It is not an optimisation that can be skipped: `@fontsource`'s files are
 * subdivided by Unicode block, and the `latin-ext` chunk does NOT contain A–Z —
 * it starts at U+0100. Registering only that chunk leaves a font that loads with
 * no error, that `document.fonts.check()` calls good, and with which any normal
 * word is drawn in the fallback typeface. Which is exactly what was happening:
 * all five factory fonts were the `latin-ext` chunk, so none of them was ever
 * used and every piece of text came out in the system's default font.
 *
 * The ranges are the same for all five families (`@fontsource` declares them in
 * its CSS) and that is why they are declared once.
 */
const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
const LATIN_EXT =
  'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF'

/** One font chunk and which characters it covers. */
export interface FontSubset {
  url: string
  unicodeRange: string
}

const partes = (latin: string, ext: string): FontSubset[] => [
  { url: latin, unicodeRange: LATIN },
  { url: ext, unicodeRange: LATIN_EXT },
]

export interface BundledFont {
  /** A stable identifier: it goes into the document, so it is not renamed. */
  id: string
  label: string
  /** The family's chunks; the browser chooses per character. */
  subsets: FontSubset[]
  /**
   * The weight axis's range, as `FontFace` wants it ('100 900').
   *
   * Four of the five are VARIABLE on purpose: with a continuous axis, the weight
   * can be modulated with the sound like any other control — fattening a
   * headline with the kick — instead of jumping between two files. Anton has no
   * axis because it is a single-weight poster font, and it is declared as such
   * rather than faking a range that does not exist.
   */
  weight: string
  /** For the dropdown: what it looks like, in a word. */
  note: string
}

export const BUNDLED_FONTS: BundledFont[] = [
  {
    id: 'inter',
    label: t('Inter'),
    subsets: partes(interUrl, interExtUrl),
    weight: '100 900',
    note: t('Grotesca'),
  },
  {
    id: 'anton',
    label: t('Anton'),
    subsets: partes(antonUrl, antonExtUrl),
    weight: '400',
    note: t('Cartel'),
  },
  {
    id: 'space-grotesk',
    label: t('Space Grotesk'),
    subsets: partes(spaceUrl, spaceExtUrl),
    weight: '300 700',
    note: t('Geométrica'),
  },
  {
    id: 'playfair',
    label: t('Playfair Display'),
    subsets: partes(playfairUrl, playfairExtUrl),
    weight: '400 900',
    note: t('Serif'),
  },
  {
    id: 'jetbrains',
    label: t('JetBrains Mono'),
    subsets: partes(jetbrainsUrl, jetbrainsExtUrl),
    weight: '100 800',
    note: t('Monoespaciada'),
  },
]

export const BUNDLED_MAP: Record<string, BundledFont | undefined> = Object.assign(
  // No prototype: a file asking for type "constructor" must get `undefined`.
  Object.create(null),
  Object.fromEntries(BUNDLED_FONTS.map((f) => [f.id, f]),),
)

/** The one used when a project names none (or when its own does not exist). */
export const DEFAULT_BUNDLED_ID = 'inter'

/**
 * The name the font is registered under in the document.
 *
 * Invented and unique by design (see the header): it never matches a system
 * font's real name, so there is no way for the browser to pick the installed one
 * instead of ours.
 */
export const cssFamily = (fontId: string) => `ar-${fontId}`

/**
 * The font stack handed to the canvas.
 *
 * It carries `sans-serif` behind as a net: if the font has not finished loading
 * — or if a project arrives with one that cannot be resolved — the text is drawn
 * all the same instead of disappearing. Seeing it in another typeface for a
 * moment is visible and fixes itself; seeing nothing looks like a bug.
 */
export const familyStack = (fontId: string) => `${cssFamily(fontId)}, sans-serif`

/**
 * How many fonts have finished loading.
 *
 * It is a counter and not a boolean because its only consumer is a redraw
 * SIGNATURE: the engine rasterises the text once and keeps the texture, so if a
 * font finishes loading AFTER that first draw, the text would be stuck with the
 * fallback typeface forever. With this number in the signature, each load forces
 * one redraw and only one.
 */
let generacion = 0
export const fontGeneration = () => generacion

/** Fonts already requested: `id` → the promise of its load (or of its failure). */
const enCurso = new Map<string, Promise<boolean>>()
/** Fonts really loaded and usable right now. */
const listas = new Set<string>()

export const isFontReady = (fontId: string) => listas.has(fontId)

/**
 * Registers a font in the document from its bytes or from its chunks.
 *
 * `FontFace` takes both; the bytes are what arrives from an embedded font (the
 * project's) and the urls, from a factory one (the bundle's own).
 *
 * A family can end up registered as SEVERAL faces with the same name and
 * different `unicodeRange`: that is how the browser joins the chunks of a font
 * split by Unicode block, picking the right one character by character.
 */
async function registrar(
  fontId: string,
  fuente: ArrayBuffer | FontSubset[],
  weight: string,
): Promise<boolean> {
  try {
    const partes: { src: ArrayBuffer | string; unicodeRange?: string }[] = Array.isArray(fuente)
      ? // `url(...)` in quotes: a url with parentheses would break the CSS rule.
        fuente.map((s) => ({ src: `url("${s.url}")`, unicodeRange: s.unicodeRange }))
      : [{ src: fuente }]

    const caras = await Promise.all(
      partes.map(async ({ src, unicodeRange }) => {
        const face = new FontFace(cssFamily(fontId), src as ArrayBuffer, {
          weight,
          ...(unicodeRange ? { unicodeRange } : {}),
        })
        await face.load()
        return face
      }),
    )
    // They are added once ALL have loaded: with one half done, the text would
    // be rasterised with half a family and the result would depend on which
    // chunk arrived first.
    for (const face of caras) document.fonts.add(face)
    listas.add(fontId)
    generacion++
    return true
  } catch (error) {
    // A corrupt file, a format this browser does not decompress, or an embedded
    // font that was left half done. The text is drawn with the fallback: it
    // looks odd, but it is visible, and the console keeps the reason why.
    console.error('No se pudo registrar la fuente', fontId, error)
    return false
  }
}

/**
 * Makes the font available for drawing. Idempotent and race-free: two layers
 * with the same font share a single load.
 *
 * `bytes` is only asked for (and only called) for embedded fonts; the factory
 * ones are resolved against their bundle url without touching the database.
 */
export function ensureFont(
  font: ProjectFont,
  bytes?: () => Promise<ArrayBuffer | null>,
): Promise<boolean> {
  const previa = enCurso.get(font.id)
  if (previa) return previa

  const carga = (async () => {
    if (font.embedded) {
      const buffer = await bytes?.()
      if (!buffer) {
        console.error('La fuente embebida no está en el proyecto:', font.label)
        return false
      }
      return registrar(font.id, buffer, font.weight)
    }
    const bundled = BUNDLED_MAP[font.bundledId ?? '']
    if (!bundled) {
      // A project written by a version with more factory fonts. No silent
      // substitute is invented: it is drawn with the fallback and said out loud,
      // which is the same thing done with an unknown effect.
      console.error('Fuente de fábrica desconocida:', font.bundledId)
      return false
    }
    return registrar(font.id, bundled.subsets, bundled.weight)
  })()

  enCurso.set(font.id, carga)
  return carga
}

/**
 * Waits for everything currently loading to finish.
 *
 * The EXPORTER uses it before the first frame, for the same reason it waits for
 * the time maps: if a font finished loading halfway through the render, the cut
 * between the fallback typeface and the real one would be baked into the file,
 * and there is no fixing it there.
 *
 * It does not wait for `document.fonts.ready` but for OUR loads: `ready` also
 * counts the interface's fonts, which paint nothing on the canvas.
 */
export async function fontsReady(): Promise<void> {
  await Promise.all([...enCurso.values()])
}

/**
 * Forgets what has been loaded. Switching project calls it: the ids belong to
 * the project, so two different projects can use the same id for different fonts
 * and keeping the previous one's would show the wrong typeface.
 *
 * The `FontFace`s already added are removed from the document; the factory ones
 * do not have to be thrown away, but they are treated the same so there are not
 * two paths.
 */
export function forgetFonts() {
  for (const face of [...document.fonts]) {
    if (face.family.startsWith('ar-')) document.fonts.delete(face)
  }
  enCurso.clear()
  listas.clear()
  generacion++
}

/** A factory font, ready to enter a project's document. */
export function bundledProjectFont(bundledId: string): ProjectFont {
  const b = BUNDLED_MAP[bundledId] ?? BUNDLED_MAP[DEFAULT_BUNDLED_ID]!
  return {
    id: `b-${b.id}`,
    label: b.label,
    weight: b.weight,
    embedded: false,
    bundledId: b.id,
  }
}
