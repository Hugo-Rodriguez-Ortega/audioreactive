/**
 * Registro de URLs `blob:` vivas.
 *
 * `URL.createObjectURL` ata el Blob a la pestaña hasta que alguien llama a
 * `revokeObjectURL`: mientras la URL exista, el navegador NO puede liberar el
 * fichero aunque nadie lo use. Un vídeo de 200 MB cambiado cinco veces son
 * 1 GB retenidos hasta recargar.
 *
 * Aquí se guarda UNA url por clave, de modo que adoptar una nueva libera
 * automáticamente la anterior de esa misma clave. Las claves de capa llevan el
 * prefijo `layer:` para poder soltarlas todas de golpe al cambiar de proyecto.
 */

const urls = new Map<string, string>()

/** Prefijo de las claves de capa, para soltarlas todas de golpe. */
export const LAYER_URL_PREFIX = 'layer:'

/** Clave de la imagen/vídeo de una capa. */
export const layerUrlKey = (layerId: string) => `${LAYER_URL_PREFIX}${layerId}`

/**
 * Registra `url` bajo `key`, soltando la que hubiera antes. Devuelve la misma
 * url por comodidad, para poder encadenarlo donde se crea.
 */
export function adoptObjectUrl(key: string, url: string): string {
  const previous = urls.get(key)
  if (previous && previous !== url) URL.revokeObjectURL(previous)
  urls.set(key, url)
  return url
}

/** Suelta la url de una clave (al borrar la capa dueña). */
export function releaseObjectUrl(key: string): void {
  const url = urls.get(key)
  if (!url) return
  URL.revokeObjectURL(url)
  urls.delete(key)
}

/**
 * Suelta todas las urls cuya clave empieza por `prefix`. Es lo que hay que
 * hacer al cerrar un proyecto: sus capas dejan de existir de golpe y nadie va a
 * llamar a `releaseObjectUrl` una por una.
 */
export function releaseObjectUrls(prefix: string): void {
  for (const [key, url] of urls) {
    if (!key.startsWith(prefix)) continue
    URL.revokeObjectURL(url)
    urls.delete(key)
  }
}
