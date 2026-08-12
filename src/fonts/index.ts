import type { ProjectFont } from '../store/tree'

/**
 * Las fuentes: las que vienen con la aplicación y las instaladas en la máquina.
 *
 * El problema que resuelve este fichero no es enseñar una lista de nombres, es
 * que **un proyecto se vea igual mañana y en otro ordenador**. Guardar
 * "Helvetica" y confiar en que exista al abrirlo rompe la única regla que el
 * resto del motor no ha roto nunca (abrir un proyecto guardado no puede cambiar
 * cómo se ve) y, peor, rompe el export: dos máquinas darían dos ficheros.
 *
 * De ahí las dos mitades:
 *
 * - **De fábrica**: cinco fuentes libres (SIL OFL 1.1, redistribuibles) que
 *   viajan dentro de la aplicación. No hace falta embeberlas en cada proyecto:
 *   las trae el programa, así que basta con apuntar cuál.
 * - **Del sistema**: las instaladas en la máquina, leídas con la Local Font
 *   Access API. En cuanto se elige una **se copian sus bytes al proyecto**
 *   (`embedded: true`), y a partir de ahí el proyecto ya no depende de que la
 *   fuente siga instalada, ni de esta máquina, ni de este navegador.
 *
 * Ninguna de las dos se resuelve por su nombre real. El `family` que se registra
 * en el documento es `ar-<id>`, un nombre inventado y único: si registráramos
 * "Inter" y la máquina tuviera además una Inter instalada, cuál de las dos gana
 * lo decidiría el navegador, y el mismo proyecto se vería distinto según lo que
 * cada uno tenga puesto — que es exactamente el fallo del que va todo esto.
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
 * Los dos TROZOS en que viene partida cada fuente de fábrica.
 *
 * No es una optimización que se pueda saltar: los ficheros de `@fontsource`
 * están subdivididos por bloque Unicode, y el trozo `latin-ext` NO contiene la
 * A–Z — empieza en U+0100. Registrar solo ese trozo deja una fuente que carga
 * sin error, que `document.fonts.check()` da por buena, y con la que cualquier
 * palabra normal se dibuja con la letra de repuesto. Que es exactamente lo que
 * pasaba: las cinco de fábrica eran el trozo `latin-ext`, así que ninguna se
 * usaba nunca y todo el texto salía con la fuente por defecto del sistema.
 *
 * Los rangos son los mismos para las cinco familias (los declara `@fontsource`
 * en su CSS) y por eso se declaran una vez.
 */
const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
const LATIN_EXT =
  'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF'

/** Un trozo de fuente y qué caracteres cubre. */
export interface FontSubset {
  url: string
  unicodeRange: string
}

const partes = (latin: string, ext: string): FontSubset[] => [
  { url: latin, unicodeRange: LATIN },
  { url: ext, unicodeRange: LATIN_EXT },
]

export interface BundledFont {
  /** Identificador estable: va al documento, así que no se renombra. */
  id: string
  label: string
  /** Los trozos de la familia; el navegador elige por carácter. */
  subsets: FontSubset[]
  /**
   * Rango del eje de peso, tal como lo quiere `FontFace` ('100 900').
   *
   * Cuatro de las cinco son VARIABLES a propósito: con un eje continuo, el
   * grosor se puede modular con el sonido como cualquier otro mando — engordar
   * un titular con el bombo — en vez de saltar entre dos ficheros. Anton no
   * tiene eje porque es una fuente de cartel de un solo peso, y se declara tal
   * cual en vez de fingir un rango que no existe.
   */
  weight: string
  /** Para el desplegable: qué pinta tiene, en una palabra. */
  note: string
}

export const BUNDLED_FONTS: BundledFont[] = [
  {
    id: 'inter',
    label: 'Inter',
    subsets: partes(interUrl, interExtUrl),
    weight: '100 900',
    note: 'Grotesca',
  },
  {
    id: 'anton',
    label: 'Anton',
    subsets: partes(antonUrl, antonExtUrl),
    weight: '400',
    note: 'Cartel',
  },
  {
    id: 'space-grotesk',
    label: 'Space Grotesk',
    subsets: partes(spaceUrl, spaceExtUrl),
    weight: '300 700',
    note: 'Geométrica',
  },
  {
    id: 'playfair',
    label: 'Playfair Display',
    subsets: partes(playfairUrl, playfairExtUrl),
    weight: '400 900',
    note: 'Serif',
  },
  {
    id: 'jetbrains',
    label: 'JetBrains Mono',
    subsets: partes(jetbrainsUrl, jetbrainsExtUrl),
    weight: '100 800',
    note: 'Monoespaciada',
  },
]

export const BUNDLED_MAP: Record<string, BundledFont | undefined> = Object.fromEntries(
  BUNDLED_FONTS.map((f) => [f.id, f]),
)

/** La que se usa cuando un proyecto no dice ninguna (o la suya no existe). */
export const DEFAULT_BUNDLED_ID = 'inter'

/**
 * El nombre con el que la fuente queda registrada en el documento.
 *
 * Inventado y único por diseño (ver la cabecera): nunca coincide con el nombre
 * real de una fuente del sistema, así que no hay forma de que el navegador
 * elija la instalada en vez de la nuestra.
 */
export const cssFamily = (fontId: string) => `ar-${fontId}`

/**
 * La pila de familias que se le pasa al canvas.
 *
 * Lleva `sans-serif` detrás como red: si la fuente aún no ha terminado de
 * cargar —o si un proyecto viene con una que no se puede resolver— el texto se
 * dibuja igual en vez de desaparecer. Que se vea con otra letra durante un
 * instante es visible y se arregla solo; que no se vea nada parece un fallo.
 */
export const familyStack = (fontId: string) => `${cssFamily(fontId)}, sans-serif`

/**
 * Cuántas fuentes han terminado de cargar.
 *
 * Es un contador y no un booleano porque su único consumidor es una FIRMA de
 * redibujado: el motor rasteriza el texto una vez y guarda la textura, así que
 * si una fuente termina de cargar DESPUÉS de ese primer dibujo, el texto se
 * quedaría con la letra de repuesto para siempre. Al entrar este número en la
 * firma, cada carga fuerza un redibujado y solo uno.
 */
let generacion = 0
export const fontGeneration = () => generacion

/** Fuentes ya pedidas: `id` → promesa de su carga (o de su fracaso). */
const enCurso = new Map<string, Promise<boolean>>()
/** Fuentes cargadas de verdad y utilizables ahora mismo. */
const listas = new Set<string>()

export const isFontReady = (fontId: string) => listas.has(fontId)

/**
 * Registra una fuente en el documento a partir de sus bytes o de sus trozos.
 *
 * `FontFace` acepta las dos cosas; los bytes son lo que llega de una fuente
 * embebida (del proyecto) y las urls, lo de una de fábrica (del propio bundle).
 *
 * Una familia puede quedar registrada como VARIAS caras con el mismo nombre y
 * distinto `unicodeRange`: es como el navegador junta los trozos de una fuente
 * partida por bloque Unicode, eligiendo el que toque carácter a carácter.
 */
async function registrar(
  fontId: string,
  fuente: ArrayBuffer | FontSubset[],
  weight: string,
): Promise<boolean> {
  try {
    const partes: { src: ArrayBuffer | string; unicodeRange?: string }[] = Array.isArray(fuente)
      ? // `url(...)` entre comillas: una url con paréntesis rompería la regla CSS.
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
    // Se añaden cuando TODAS han cargado: con una a medias, el texto se
    // rasterizaría con media familia y el resultado dependería de qué trozo
    // llegó antes.
    for (const face of caras) document.fonts.add(face)
    listas.add(fontId)
    generacion++
    return true
  } catch (error) {
    // Fichero corrupto, formato que este navegador no descomprime, o una fuente
    // embebida que se quedó a medias. El texto se dibuja con la de repuesto: se
    // ve raro, pero se ve, y en la consola queda por qué.
    console.error('No se pudo registrar la fuente', fontId, error)
    return false
  }
}

/**
 * Deja la fuente disponible para dibujar. Idempotente y sin carreras: dos capas
 * con la misma fuente comparten una sola carga.
 *
 * `bytes` solo se pide (y solo se llama) para las fuentes embebidas; las de
 * fábrica se resuelven contra su url del bundle sin tocar la base de datos.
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
      // Un proyecto escrito por una versión con más fuentes de fábrica. No se
      // inventa un sustituto silencioso: se dibuja con la de repuesto y queda
      // dicho, que es lo mismo que se hace con un efecto desconocido.
      console.error('Fuente de fábrica desconocida:', font.bundledId)
      return false
    }
    return registrar(font.id, bundled.subsets, bundled.weight)
  })()

  enCurso.set(font.id, carga)
  return carga
}

/**
 * Espera a que termine todo lo que está cargándose ahora mismo.
 *
 * Lo usa el EXPORTADOR antes del primer fotograma, por el mismo motivo por el
 * que espera a los mapas de tiempo: si una fuente terminara de cargar a mitad
 * del render, el corte entre la letra de repuesto y la de verdad quedaría
 * grabado dentro del fichero, y ahí ya no hay forma de arreglarlo.
 *
 * No espera a `document.fonts.ready` sino a NUESTRAS cargas: `ready` también
 * cuenta las fuentes de la interfaz, que no pintan nada en el lienzo.
 */
export async function fontsReady(): Promise<void> {
  await Promise.all([...enCurso.values()])
}

/**
 * Olvida lo cargado. Lo llama el cambio de proyecto: los ids son del proyecto,
 * así que dos proyectos distintos pueden usar el mismo id para fuentes
 * distintas y quedarse con la del anterior sería enseñar la letra equivocada.
 *
 * Las `FontFace` ya añadidas se quitan del documento; las de fábrica no hace
 * falta tirarlas, pero se tratan igual para no tener dos caminos.
 */
export function forgetFonts() {
  for (const face of [...document.fonts]) {
    if (face.family.startsWith('ar-')) document.fonts.delete(face)
  }
  enCurso.clear()
  listas.clear()
  generacion++
}

/** Una fuente de fábrica, lista para entrar en el documento de un proyecto. */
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
