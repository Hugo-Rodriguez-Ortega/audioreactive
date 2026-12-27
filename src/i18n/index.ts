/**
 * The interface's two languages. The Spanish text written in the code is the
 * key; `en.ts` holds its English. A missing entry shows the Spanish.
 *
 * Changing language reloads the page, so `t` can be used anywhere, including
 * module-level constants.
 */
import { EN } from './en'

export type Lang = 'en' | 'es'
const LANG_KEY = 'audioreactive:lang'
// `VITE_DEFAULT_LANG` lets the browser tests, written against Spanish, keep it.
const FALLBACK: Lang = import.meta.env?.VITE_DEFAULT_LANG === 'es' ? 'es' : 'en'

const stored = (): string | null => {
  try {
    return localStorage.getItem(LANG_KEY)
  } catch {
    return null // no storage (Node, private mode)
  }
}

export const lang: Lang = stored() === 'es' ? 'es' : stored() === 'en' ? 'en' : FALLBACK

export function setLang(next: Lang) {
  localStorage.setItem(LANG_KEY, next)
  location.reload()
}

/** `{0}`, `{1}`… are replaced by the arguments, in order. */
export function t(es: string, ...args: unknown[]): string {
  const text = lang === 'en' ? (EN[es] ?? es) : es
  return args.length ? text.replace(/\{(\d)\}/g, (_, i) => String(args[Number(i)])) : text
}
