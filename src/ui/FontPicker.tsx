import { useRef, useState } from 'react'
import { useStore } from '../store/useStore'
import { BUNDLED_FONTS, bundledProjectFont, isFontReady } from '../fonts'
import { embedFont } from '../fonts/project'
import {
  canQueryLocalFonts,
  EXTERNAL_WEIGHT,
  FONT_FILE_ACCEPT,
  fontFileLabel,
  isFontFile,
  queryLocalFonts,
  type LocalFontData,
} from '../fonts/local'

/**
 * Elegir una fuente del proyecto: la de una capa de texto o la de un efecto que
 * sella caracteres (las Bolas). Quién la recibe lo decide `onChoose`.
 *
 * Tres orígenes, y el orden en que aparecen no es casual:
 *
 * 1. **Las de fábrica**, siempre disponibles y libres. Es lo que se ve al
 *    entrar, sin pedir permiso a nadie y sin depender del navegador.
 * 2. **Las instaladas en la máquina**, detrás de un botón. El permiso se pide
 *    AQUÍ y no al arrancar: un permiso que salta nada más entrar, sin que se vea
 *    para qué, se deniega — y una vez denegado no se vuelve a preguntar.
 * 3. **Un fichero suelto**, que no pide permiso a nadie y funciona en cualquier
 *    navegador. Es la única vía en Firefox y Safari, y la salida cuando la
 *    fuente que hace falta no está instalada.
 *
 * Los tres acaban en lo mismo: la fuente entra en el documento y, si viene de
 * fuera, **sus bytes se copian al proyecto en ese momento**. A partir de ahí el
 * proyecto ya no depende de esta máquina.
 */

type Estado =
  | { kind: 'idle' }
  | { kind: 'cargando' }
  | { kind: 'lista'; fuentes: LocalFontData[] }
  | { kind: 'denegado' }
  | { kind: 'no-soportado' }

/** Id estable dentro del proyecto: elegir dos veces la misma fuente no la duplica. */
const idDeSistema = (postscriptName: string) =>
  `l-${postscriptName.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}`
const idDeFichero = (file: File) =>
  `f-${file.name.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}-${file.size}`

export function FontPicker({
  fontId,
  onChoose,
}: {
  fontId: string
  /** Se llama con el id de la fuente ya dada de alta en el documento. */
  onChoose: (fontId: string) => void
}) {
  const fonts = useStore((s) => s.fonts)
  const [estado, setEstado] = useState<Estado>({ kind: 'idle' })
  const [error, setError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  /** Las de fábrica que este proyecto todavía no ha dado de alta. */
  const sinUsar = BUNDLED_FONTS.filter(
    (b) => !fonts.some((f) => f.bundledId === b.id),
  )

  const elegir = (id: string) => {
    setError(null)
    // Una de fábrica que aún no estaba en el documento: se da de alta al
    // elegirla. `addProjectFont` es idempotente, así que dos capas con la misma
    // fuente comparten una sola entrada.
    if (id.startsWith('bundled:')) {
      const font = bundledProjectFont(id.slice('bundled:'.length))
      useStore.getState().addProjectFont(font)
      onChoose(font.id)
      return
    }
    onChoose(id)
  }

  const pedirLocales = async () => {
    setError(null)
    if (!canQueryLocalFonts()) return setEstado({ kind: 'no-soportado' })
    setEstado({ kind: 'cargando' })
    const r = await queryLocalFonts()
    if (r.kind === 'ok') setEstado({ kind: 'lista', fuentes: r.fonts })
    else setEstado({ kind: r.kind === 'unsupported' ? 'no-soportado' : 'denegado' })
  }

  const usarLocal = async (postscriptName: string) => {
    if (estado.kind !== 'lista') return
    const data = estado.fuentes.find((f) => f.postscriptName === postscriptName)
    if (!data) return
    setError(null)
    try {
      const blob = await data.blob()
      const id = idDeSistema(data.postscriptName)
      const ok = await embedFont(
        { id, label: data.fullName, weight: EXTERNAL_WEIGHT, embedded: true },
        blob,
        `${data.postscriptName}.font`,
      )
      if (!ok) return setError('Esa fuente no se ha podido leer.')
      onChoose(id)
    } catch {
      // Leer el fichero de una fuente del sistema puede fallar (la fuente está
      // protegida, o el permiso se revocó entre la lista y el clic).
      setError('No se ha podido copiar esa fuente al proyecto.')
    }
  }

  const usarFichero = async (file: File) => {
    setError(null)
    if (!isFontFile(file)) {
      return setError('Eso no parece una fuente (.ttf, .otf, .woff, .woff2).')
    }
    const id = idDeFichero(file)
    const ok = await embedFont(
      { id, label: fontFileLabel(file), weight: EXTERNAL_WEIGHT, embedded: true },
      file,
      file.name,
    )
    if (!ok) return setError('Ese fichero de fuente no se ha podido registrar.')
    onChoose(id)
  }

  const actual = fonts.find((f) => f.id === fontId)

  return (
    <div className="font-picker">
      <div className="slider-row">
        <span>Fuente</span>
        <select
          className="source-select"
          value={fontId}
          onChange={(e) => elegir(e.target.value)}
        >
          {/* Sin fuente resoluble: se dice, en vez de enseñar el desplegable
              en blanco como si no pasara nada. */}
          {!actual && <option value={fontId}>Sin fuente (letra de repuesto)</option>}
          {fonts.length > 0 && (
            <optgroup label="En este proyecto">
              {fonts.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                  {f.embedded ? ' · embebida' : ''}
                </option>
              ))}
            </optgroup>
          )}
          {sinUsar.length > 0 && (
            <optgroup label="De fábrica">
              {sinUsar.map((b) => (
                <option key={b.id} value={`bundled:${b.id}`}>
                  {b.label} · {b.note}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>

      {/* Una fuente elegida que aún no ha terminado de cargar dibuja con la
          letra de repuesto durante un instante. Decirlo evita que parezca que la
          elección no ha funcionado. */}
      {actual && !isFontReady(actual.id) && (
        <p className="hint no-margin">Cargando «{actual.label}»…</p>
      )}

      <div className="font-picker-actions">
        {estado.kind !== 'lista' && (
          <button className="add-effect-btn" onClick={pedirLocales} disabled={estado.kind === 'cargando'}>
            {estado.kind === 'cargando' ? 'Leyendo…' : 'Usar mis fuentes'}
          </button>
        )}
        <button className="add-effect-btn" onClick={() => fileInput.current?.click()}>
          Cargar fichero
        </button>
        <input
          ref={fileInput}
          type="file"
          accept={FONT_FILE_ACCEPT}
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void usarFichero(file)
            e.target.value = ''
          }}
        />
      </div>

      {estado.kind === 'lista' && (
        <div className="slider-row">
          <span>Instaladas</span>
          <select
            className="source-select"
            value=""
            onChange={(e) => {
              if (e.target.value) void usarLocal(e.target.value)
              e.target.value = ''
            }}
          >
            <option value="">{estado.fuentes.length} disponibles…</option>
            {estado.fuentes.map((f) => (
              <option key={f.postscriptName} value={f.postscriptName}>
                {f.fullName}
              </option>
            ))}
          </select>
        </div>
      )}

      {estado.kind === 'denegado' && (
        <p className="hint no-margin">
          No se ha dado permiso para leer las fuentes del sistema. Se puede
          conceder desde el candado de la barra de direcciones, o cargar la
          fuente como fichero.
        </p>
      )}
      {estado.kind === 'no-soportado' && (
        <p className="hint no-margin">
          Este navegador no sabe leer las fuentes instaladas (hoy solo Chrome y
          derivados). Las de fábrica y los ficheros sueltos funcionan igual.
        </p>
      )}
      {error && <p className="hint no-margin">{error}</p>}

      <p className="hint no-margin">
        Una fuente que venga de fuera se copia DENTRO del proyecto, así que se ve
        igual en otro ordenador. Ojo al compartir un `.arproj`: eso incluye la
        fuente, y redistribuirla puede no estar permitido por su licencia.
      </p>
    </div>
  )
}
