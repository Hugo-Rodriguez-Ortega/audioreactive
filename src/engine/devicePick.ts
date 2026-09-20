/**
 * Finding a saved device again among the ones connected right now.
 *
 * The `deviceId` the browser gives out belongs to each origin and each profile,
 * and it changes when site data is cleared or when the project is opened on
 * another computer. The label («MacBook Pro Microphone», «BlackHole 2ch») is
 * what a person actually recognises, so the search goes by id first and by
 * label afterwards.
 *
 * Pure, so the cases that fail silently can be checked with no browser: picking
 * a different device without saying so, or writing off one that is still
 * there.
 */

export interface DeviceLike {
  deviceId: string
  label: string
}

/**
 * How it was found:
 * - `id`: the very same device, no doubt about it.
 * - `label` / `label-loose`: a different id with the same name (another computer,
 *   cleared data).
 * - `none`: it is not connected.
 * - `unknown`: it cannot be known yet — without permission the browser gives
 *   empty labels and searching by name would be guessing.
 */
export type DeviceMatch = 'id' | 'label' | 'label-loose' | 'none' | 'unknown'

/**
 * The label without the trimmings that change between machines or sessions: the
 * default-device prefix and the USB vendor-and-model suffix, of the
 * `(05ac:8514)` kind.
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
