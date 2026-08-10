/**
 * Las fuentes instaladas en la máquina de quien usa la aplicación.
 *
 * Se leen con la **Local Font Access API** (`queryLocalFonts`), que pide permiso
 * explícito la primera vez y solo existe en Chrome y derivados. Nada de esto es
 * un requisito: sin permiso, o en Firefox y Safari, quedan las cinco fuentes de
 * fábrica y el camino de arrastrar un fichero — que no pide permiso a nadie y
 * funciona en cualquier navegador.
 *
 * **El permiso se pide al abrir el desplegable, no al arrancar.** Un permiso que
 * salta nada más entrar, sin que se vea para qué, se deniega — y una vez
 * denegado, el navegador no lo vuelve a preguntar. Pedido dentro del selector de
 * fuente, con el botón delante, se entiende qué se está concediendo.
 */

/** Lo que devuelve `queryLocalFonts` por cada fuente instalada. */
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

/** ¿Sabe este navegador leer las fuentes del sistema? */
export const canQueryLocalFonts = () =>
  typeof window !== 'undefined' && typeof window.queryLocalFonts === 'function'

export type LocalFontsResult =
  | { kind: 'ok'; fonts: LocalFontData[] }
  /** El navegador no tiene la API (Firefox, Safari). */
  | { kind: 'unsupported' }
  /** Se pidió el permiso y se dijo que no (o ya estaba denegado). */
  | { kind: 'denied' }

/**
 * Pide las fuentes del sistema. **Tiene que llamarse desde un clic**: sin
 * activación reciente del usuario el navegador rechaza la petición sin
 * preguntar, igual que pasa con `showSaveFilePicker` en el export.
 *
 * Vienen ordenadas por nombre y sin repetidas: el sistema lista una entrada por
 * ESTILO (Regular, Bold, Oblique…) y todas comparten `fullName` cuando la
 * familia es variable, así que sin desduplicar el desplegable saldría con la
 * misma fuente veinte veces.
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
    // `SecurityError` (sin gesto) o `NotAllowedError` (denegado) — para quien
    // mira la pantalla son lo mismo: no hay lista.
    return { kind: 'denied' }
  }
}

/**
 * El rango de peso con el que se registra una fuente que viene de fuera.
 *
 * Se declara ancho A PROPÓSITO, y tiene truco. Si la fuente es VARIABLE, esto
 * deja disponible su eje entero y el mando de grosor la mueve de verdad; si es
 * de un solo peso, el navegador la usa para cualquier grosor que se pida y el
 * mando simplemente no hace nada. Sin esto, pedir un grosor que la fuente no
 * declara haría que el navegador se inventara una negrita sintética — engordar
 * el trazo a base de repintarlo— que no es lo que la tipografía dice.
 *
 * Leer los ejes de verdad exigiría parsear la tabla `fvar` del fichero. No
 * cambiaría el resultado: el navegador ya recorta la variación al rango real.
 */
export const EXTERNAL_WEIGHT = '1 1000'

/** Extensiones que un navegador sabe registrar como `FontFace`. */
export const FONT_FILE_ACCEPT = '.ttf,.otf,.woff,.woff2'

const EXTENSIONES = /\.(ttf|otf|woff2?)$/i

export const isFontFile = (file: File) => EXTENSIONES.test(file.name)

/** Nombre presentable de un fichero de fuente: «Roboto-Bold.ttf» → «Roboto-Bold». */
export const fontFileLabel = (file: File) => file.name.replace(EXTENSIONES, '')
