import { t } from '../i18n'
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
 * Choosing one of the project's fonts: a text layer's, or that of an effect
 * that stamps characters (the Balls). `onChoose` decides who receives it.
 *
 * Three sources, and the order they appear in is not accidental:
 *
 * 1. **The factory ones**, always available and free. That is what you see on
 *    arrival, asking nobody for permission and depending on no browser.
 * 2. **The ones installed on the machine**, behind a button. Permission is
 *    asked for HERE and not at startup: a permission prompt that fires the
 *    moment you walk in, with no visible reason, gets denied — and once denied
 *    it is never asked again.
 * 3. **A loose file**, which asks nobody for permission and works in any
 *    browser. It is the only route in Firefox and Safari, and the way out when
 *    the font you need is not installed.
 *
 * All three end in the same place: the font enters the document and, if it came
 * from outside, **its bytes are copied into the project right then**. From that
 * point on the project no longer depends on this machine.
 */

type Estado =
  | { kind: 'idle' }
  | { kind: 'cargando' }
  | { kind: 'lista'; fuentes: LocalFontData[] }
  | { kind: 'denegado' }
  | { kind: 'no-soportado' }

/** A stable id within the project: choosing the same font twice does not duplicate it. */
const idDeSistema = (postscriptName: string) =>
  `l-${postscriptName.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}`
const idDeFichero = (file: File) =>
  `f-${file.name.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}-${file.size}`

export function FontPicker({
  fontId,
  onChoose,
}: {
  fontId: string
  /** Called with the id of the font once it is registered in the document. */
  onChoose: (fontId: string) => void
}) {
  const fonts = useStore((s) => s.fonts)
  const [estado, setEstado] = useState<Estado>({ kind: 'idle' })
  const [error, setError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  /** The factory ones this project has not registered yet. */
  const sinUsar = BUNDLED_FONTS.filter(
    (b) => !fonts.some((f) => f.bundledId === b.id),
  )

  const elegir = (id: string) => {
    setError(null)
    // A factory one that was not in the document yet: it is registered when
    // chosen. `addProjectFont` is idempotent, so two layers using the same font
    // share a single entry.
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
      if (!ok) return setError(t('Esa fuente no se ha podido leer.'))
      onChoose(id)
    } catch {
      // Reading a system font's file can fail (the font is protected, or the
      // permission was revoked between listing and clicking).
      setError(t('No se ha podido copiar esa fuente al proyecto.'))
    }
  }

  const usarFichero = async (file: File) => {
    setError(null)
    if (!isFontFile(file)) {
      return setError(t('Eso no parece una fuente (.ttf, .otf, .woff, .woff2).'))
    }
    const id = idDeFichero(file)
    const ok = await embedFont(
      { id, label: fontFileLabel(file), weight: EXTERNAL_WEIGHT, embedded: true },
      file,
      file.name,
    )
    if (!ok) return setError(t('Ese fichero de fuente no se ha podido registrar.'))
    onChoose(id)
  }

  const actual = fonts.find((f) => f.id === fontId)

  return (
    <div className="font-picker">
      <div className="slider-row">
        <span>{t('Fuente')}</span>
        <select
          className="source-select"
          value={fontId}
          onChange={(e) => elegir(e.target.value)}
        >
          {/* Sin fuente resoluble: se dice, en vez de enseñar el desplegable
              en blanco como si no pasara nada. */}
          {!actual && <option value={fontId}>{t('Sin fuente (letra de repuesto)')}</option>}
          {fonts.length > 0 && (
            <optgroup label={t('En este proyecto')}>
              {fonts.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                  {f.embedded ? t(' · embebida') : ''}
                </option>
              ))}
            </optgroup>
          )}
          {sinUsar.length > 0 && (
            <optgroup label={t('De fábrica')}>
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
        <p className="hint no-margin">{t('Cargando «')}{actual.label}»…</p>
      )}

      <div className="font-picker-actions">
        {estado.kind !== 'lista' && (
          <button className="add-effect-btn" onClick={pedirLocales} disabled={estado.kind === 'cargando'}>
            {estado.kind === 'cargando' ? t('Leyendo…') : t('Usar mis fuentes')}
          </button>
        )}
        <button className="add-effect-btn" onClick={() => fileInput.current?.click()}>
          {t('Cargar fichero')}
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
          <span>{t('Instaladas')}</span>
          <select
            className="source-select"
            value=""
            onChange={(e) => {
              if (e.target.value) void usarLocal(e.target.value)
              e.target.value = ''
            }}
          >
            <option value="">{estado.fuentes.length} {t('disponibles…')}</option>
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
          {t('No se ha dado permiso para leer las fuentes del sistema. Se puede conceder desde el candado de la barra de direcciones, o cargar la fuente como fichero.')}
        </p>
      )}
      {estado.kind === 'no-soportado' && (
        <p className="hint no-margin">
          {t('Este navegador no sabe leer las fuentes instaladas (hoy solo Chrome y derivados). Las de fábrica y los ficheros sueltos funcionan igual.')}
        </p>
      )}
      {error && <p className="hint no-margin">{error}</p>}

      <p className="hint no-margin">
        {t('Una fuente que venga de fuera se copia DENTRO del proyecto, así que se ve igual en otro ordenador. Ojo al compartir un `.arproj`: eso incluye la fuente, y redistribuirla puede no estar permitido por su licencia.')}
      </p>
    </div>
  )
}
