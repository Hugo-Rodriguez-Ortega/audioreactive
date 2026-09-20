/**
 * A registry of live `blob:` URLs.
 *
 * `URL.createObjectURL` ties the Blob to the tab until someone calls
 * `revokeObjectURL`: while the URL exists the browser CANNOT free the file,
 * even if nobody is using it. A 200 MB video swapped five times is 1 GB held
 * until you reload.
 *
 * ONE url per key is kept here, so adopting a new one automatically releases
 * the previous one under that same key. Layer keys carry the `layer:` prefix so
 * they can all be dropped at once when switching projects.
 */

const urls = new Map<string, string>()

/** Prefix for layer keys, so they can all be dropped at once. */
export const LAYER_URL_PREFIX = 'layer:'

/** Key for a layer's image/video. */
export const layerUrlKey = (layerId: string) => `${LAYER_URL_PREFIX}${layerId}`

/**
 * Registers `url` under `key`, releasing whatever was there before. It returns
 * the same url for convenience, so it can be chained where the url is made.
 */
export function adoptObjectUrl(key: string, url: string): string {
  const previous = urls.get(key)
  if (previous && previous !== url) URL.revokeObjectURL(previous)
  urls.set(key, url)
  return url
}

/** Releases a key's url (when the owning layer is deleted). */
export function releaseObjectUrl(key: string): void {
  const url = urls.get(key)
  if (!url) return
  URL.revokeObjectURL(url)
  urls.delete(key)
}

/**
 * Releases every url whose key starts with `prefix`. That is what has to happen
 * when closing a project: its layers stop existing all at once and nobody is
 * going to call `releaseObjectUrl` one by one.
 */
export function releaseObjectUrls(prefix: string): void {
  for (const [key, url] of urls) {
    if (!key.startsWith(prefix)) continue
    URL.revokeObjectURL(url)
    urls.delete(key)
  }
}
