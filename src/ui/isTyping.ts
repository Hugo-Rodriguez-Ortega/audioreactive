/** Inputs that take focus on click but have no text of their own to undo or type. */
const NOT_TEXT = new Set(['range', 'color', 'checkbox', 'radio', 'button', 'file'])

/** Whether shortcuts must keep their hands off: the user is writing in a field. */
export function isTyping(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el instanceof HTMLInputElement) return !NOT_TEXT.has(el.type)
  return el.tagName === 'TEXTAREA' || el.isContentEditable
}
