/**
 * Reencontrar un dispositivo guardado entre los que hay conectados ahora.
 *
 * El `deviceId` que da el navegador es propio de cada origen y de cada perfil, y
 * cambia al borrar los datos del sitio o al abrir el proyecto en otro ordenador.
 * La etiqueta («MacBook Pro Microphone», «BlackHole 2ch») es lo que de verdad
 * reconoce una persona, así que se busca primero por id y después por etiqueta.
 *
 * Puro, para comprobar sin navegador los casos que fallan en silencio: coger
 * otro dispositivo sin avisar, o dar por perdido uno que sigue ahí.
 */

export interface DeviceLike {
  deviceId: string
  label: string
}

/**
 * Cómo se ha encontrado:
 * - `id`: el mismo dispositivo, sin dudas.
 * - `label` / `label-loose`: otro id con el mismo nombre (otro ordenador, datos borrados).
 * - `none`: no está conectado.
 * - `unknown`: todavía no se puede saber — sin permiso, el navegador da las
 *   etiquetas vacías y buscar por nombre sería adivinar.
 */
export type DeviceMatch = 'id' | 'label' | 'label-loose' | 'none' | 'unknown'

/**
 * La etiqueta sin los adornos que cambian entre máquinas o sesiones: el
 * prefijo del dispositivo predeterminado y el sufijo de fabricante y modelo
 * USB, del tipo `(05ac:8514)`.
 */
export function looseLabel(label: string): string {
  return label
    .replace(/^(default|predeterminado)\s*-\s*/i, '')
    .replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '')
    .trim()
    .toLowerCase()
}

export function pickDevice(
  saved: DeviceLike | null,
  devices: readonly DeviceLike[],
): { device: DeviceLike | null; match: DeviceMatch } {
  if (!saved) return { device: null, match: 'none' }

  const porId = devices.find((d) => d.deviceId === saved.deviceId)
  if (porId) return { device: porId, match: 'id' }

  const conEtiquetas = devices.some((d) => d.label)
  if (!conEtiquetas) return { device: null, match: devices.length ? 'unknown' : 'none' }
  if (!saved.label) return { device: null, match: 'none' }

  const porEtiqueta = devices.find((d) => d.label === saved.label)
  if (porEtiqueta) return { device: porEtiqueta, match: 'label' }

  const suelta = looseLabel(saved.label)
  const parecido = devices.find((d) => d.label && looseLabel(d.label) === suelta)
  if (parecido) return { device: parecido, match: 'label-loose' }

  return { device: null, match: 'none' }
}
