import { useEffect, useRef, useState } from 'react'

/**
 * El número que acompaña a un deslizador, editable a mano.
 *
 * El deslizador es cómodo para buscar, pero pésimo para acertar: si quieres
 * exactamente 45° o una escala de 1.5, arrastrar es una lotería. Esto deja
 * clicar el número y escribirlo.
 *
 * Detalles que hacen que se comporte bien y que no son evidentes:
 *
 *  - **Mientras escribes NO se toca el documento.** Hay un borrador local: si
 *    cada tecla se enviara al store, escribir «-0.5» pasaría por «-» (no es un
 *    número), por «-0» y por «-0.», y el valor iría dando tumbos — además de
 *    llenar el historial de deshacer. Se confirma al salir o con Enter.
 *  - **Escape cancela** y devuelve el valor de antes.
 *  - **Al enfocar se selecciona todo**, para poder teclear encima sin borrar.
 *  - **Flechas arriba/abajo** mueven un paso (con ⇧, diez), como en cualquier
 *    campo numérico.
 *  - Fuera del foco muestra SIEMPRE el valor del documento: si el deslizador
 *    (o el audio) lo mueve, el número lo refleja al momento.
 */
export function NumberValue({
  value,
  min,
  max,
  step,
  unit = '',
  scale = 1,
  onChange,
  title,
}: {
  /** Valor tal como vive en el documento. */
  value: number
  min: number
  max: number
  step: number
  /** Se pinta detrás del número y no forma parte de lo editable. */
  unit?: string
  /**
   * Factor entre lo que se ve y lo que se guarda. El umbral y la opacidad se
   * enseñan en % (0–100) pero por dentro van de 0 a 1: `scale = 100`.
   */
  scale?: number
  onChange: (value: number) => void
  title?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  /**
   * Marca que la salida del campo es una CANCELACIÓN.
   *
   * Escape tiene que soltar el foco, y soltar el foco dispara `onBlur`, que
   * normalmente confirma. Sin esta marca, cancelar acababa guardando justo lo
   * que se quería descartar: React aún no ha repintado cuando llega el `blur`,
   * así que el campo sigue teniendo el texto tecleado.
   */
  const cancelling = useRef(false)

  // Cuántos decimales tiene sentido enseñar, deducido del paso ya escalado.
  const shown = step * scale
  const decimals = Math.max(0, Math.min(4, -Math.floor(Math.log10(shown))))

  const format = (v: number) => {
    let s = (v * scale).toFixed(decimals)
    // Sin ceros de relleno: «1» en vez de «1.00», pero «1.25» intacto.
    if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '')
    return s === '-0' ? '0' : s
  }

  const clamp = (v: number) => Math.max(min, Math.min(max, v))

  /** Pasa lo tecleado al documento. Si no es un número, no cambia nada. */
  function commit(text: string) {
    // Se aceptan la coma decimal y un '%' o unidad pegada, que es lo que sale
    // de copiar y pegar un valor de otro sitio.
    const limpio = text.replace(',', '.').replace(/[^\d.eE+-]/g, '')
    const n = Number(limpio)
    if (limpio !== '' && Number.isFinite(n)) onChange(clamp(n / scale))
    setDraft(null)
  }

  function nudge(direction: 1 | -1, big: boolean) {
    onChange(clamp(value + direction * step * (big ? 10 : 1)))
  }

  // Al entrar en el campo, todo seleccionado: teclear sustituye.
  useEffect(() => {
    if (draft !== null) input.current?.select()
    // Solo al pasar de "no editando" a "editando".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft === null])

  return (
    <label className="slider-val" title={title ?? 'Clica para escribir el valor'}>
      <input
        ref={input}
        type="text"
        inputMode="decimal"
        className="num-input"
        // Fuera del foco manda el documento; dentro, lo que estés escribiendo.
        value={draft ?? format(value)}
        // El ancho sigue al contenido para que no baile al cambiar de cifras.
        size={Math.max(2, (draft ?? format(value)).length)}
        onFocus={() => setDraft(format(value))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => {
          if (cancelling.current) {
            cancelling.current = false
            setDraft(null)
            return
          }
          commit(e.target.value)
        }}
        onKeyDown={(e) => {
          // Sin esto, ⌫ dentro del campo borraría la capa seleccionada.
          e.stopPropagation()
          if (e.key === 'Enter') {
            commit(e.currentTarget.value)
            e.currentTarget.blur()
          } else if (e.key === 'Escape') {
            cancelling.current = true
            e.currentTarget.blur()
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            setDraft(null)
            nudge(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey)
          }
        }}
        // Clicar el número no debe seleccionar la tarjeta ni arrastrarla.
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      />
      {unit}
    </label>
  )
}
