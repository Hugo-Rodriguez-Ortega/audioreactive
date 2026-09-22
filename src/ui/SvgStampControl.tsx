import { useRef, useState } from 'react'
import { MAX_SVGS, decodeSvgList, encodeSvgList, sanitizeSvg } from '../shapes/svgStamp'

/**
 * The SVGs a «Bolas» effect stamps with: import, thumbnails, remove.
 *
 * The value is the knob's text (a JSON list, see `shapes/svgStamp.ts`); this
 * control only reads and rewrites it. Importing ADDS to what is there — to swap
 * one logo for another, remove it with ✕ — so building a set of five does not
 * need picking the five in one go.
 */
export function SvgStampControl({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const lista = decodeSvgList(value)

  async function importar(files: File[]) {
    const nuevos: string[] = []
    const fallos: string[] = []
    for (const f of files) {
      try {
        nuevos.push(sanitizeSvg(await f.text()))
      } catch (e) {
        fallos.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    const junta = [...lista, ...nuevos]
    if (junta.length > MAX_SVGS) {
      fallos.push(`Caben ${MAX_SVGS} SVG por efecto: ${junta.length - MAX_SVGS} se quedaron fuera.`)
    }
    setAviso(fallos.length ? fallos.join(' · ') : null)
    if (nuevos.length) onChange(encodeSvgList(junta))
  }

  const quitar = (i: number) => onChange(encodeSvgList(lista.filter((_, j) => j !== i)))

  return (
    <div className="svg-stamp">
      <div className="slider-row">
        <span>{label}</span>
        <button
          className="add-effect-btn"
          onClick={() => input.current?.click()}
          title="Importar uno o varios SVG para sellar las bolas"
        >
          ⬡ Cargar SVG
        </button>
        {lista.length > 0 && (
          <button className="add-effect-btn" onClick={() => onChange('')} title="Quitar todos los SVG">
            Vaciar
          </button>
        )}
      </div>
      {lista.length > 0 && (
        <div className="svg-stamp-list">
          {lista.map((svg, i) => (
            <div className="svg-stamp-item" key={i}>
              <img alt={`SVG ${i + 1}`} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} />
              <button onClick={() => quitar(i)} title="Quitar este SVG">
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
      {lista.length === 0 && (
        <p className="hint no-margin">Sin SVG: con la forma «SVG» no se sella nada.</p>
      )}
      {aviso && <p className="hint no-margin warn-hint">{aviso}</p>}
      <input
        ref={input}
        type="file"
        accept=".svg,image/svg+xml"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length) void importar(files)
        }}
      />
    </div>
  )
}
