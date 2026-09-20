/**
 * The fonts installed on the machine of whoever is using the application.
 *
 * They are read with the **Local Font Access API** (`queryLocalFonts`), which
 * asks for explicit permission the first time and only exists in Chrome and its
 * derivatives. None of this is a requirement: with no permission, or in Firefox
 * and Safari, there are still the five factory fonts and the route of dragging
 * in a file — which asks nobody for permission and works in any browser.
 *
 * **Permission is asked for when the dropdown is opened, not at startup.** A
 * permission prompt that fires the moment you walk in, with no visible reason,
 * gets denied — and once denied, the browser never asks again. Asked for inside
 * the font picker, with the button right there, it is clear what is being
 * granted.
 */

/** What `queryLocalFonts` returns for each installed font. */
export interface LocalFontData {
  postscriptName: string
  fullName: string
  family: string
  style: string
  blob(): Promise<Blob>
}

declare global {
  interface Window {
    queryLocalFonts?: () => Promise<LocalFontData[]>
  }
}

/** Can this browser read the system fonts? */
export const canQueryLocalFonts = () =>
  typeof window !== 'undefined' && typeof window.queryLocalFonts === 'function'

export type LocalFontsResult =
  | { kind: 'ok'; fonts: LocalFontData[] }
  /** The browser does not have the API (Firefox, Safari). */
  | { kind: 'unsupported' }
  /** Permission was asked for and refused (or was already denied). */
  | { kind: 'denied' }

/**
 * Asks for the system fonts. **It has to be called from a click**: with no
 * recent user activation the browser refuses the request without asking, just as
 * happens with `showSaveFilePicker` in the export.
 *
 * They come sorted by name and deduplicated: the system lists one entry per
 * STYLE (Regular, Bold, Oblique…) and they all share a `fullName` when the
 * family is variable, so without deduplicating the dropdown would show the same
 * font twenty times.
 */
export async function queryLocalFonts(): Promise<LocalFontsResult> {
  if (!canQueryLocalFonts()) return { kind: 'unsupported' }
  try {
    const fonts = await window.queryLocalFonts!()
    const vistas = new Set<string>()
    const unicas: LocalFontData[] = []
    for (const f of fonts) {
      if (vistas.has(f.postscriptName)) continue
      vistas.add(f.postscriptName)
      unicas.push(f)
    }
    unicas.sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'))
    return { kind: 'ok', fonts: unicas }
  } catch {
    // `SecurityError` (no gesture) or `NotAllowedError` (denied) — for whoever
    // is looking at the screen they are the same thing: there is no list.
    return { kind: 'denied' }
  }
}

/**
 * The weight range an outside font is registered with.
 *
 * It is declared wide ON PURPOSE, and there is a trick to it. If the font is
 * VARIABLE, this leaves its whole axis available and the weight control really
 * moves it; if it is a single weight, the browser uses it for whatever weight is
 * asked for and the control simply does nothing. Without this, asking for a
 * weight the font does not declare would have the browser invent a synthetic
 * bold — fattening the stroke by repainting it — which is not what the typeface
 * says.
 *
 * Reading the real axes would mean parsing the file's `fvar` table. It would not
 * change the result: the browser already clamps the variation to the real
 * range.
 */
export const EXTERNAL_WEIGHT = '1 1000'

/** Extensions a browser knows how to register as a `FontFace`. */
export const FONT_FILE_ACCEPT = '.ttf,.otf,.woff,.woff2'

const EXTENSIONES = /\.(ttf|otf|woff2?)$/i

export const isFontFile = (file: File) => EXTENSIONES.test(file.name)

/** A presentable name for a font file: «Roboto-Bold.ttf» → «Roboto-Bold». */
export const fontFileLabel = (file: File) => file.name.replace(EXTENSIONES, '')
