/**
 * The shaped level (0..1) of each CONTROL, published by the engine on every
 * frame and read by the meter and the oscilloscope on its card.
 *
 * It lives outside the store on purpose: this is 60 writes per second per
 * control, and putting them into React state would repaint the whole panel
 * non-stop. The UI reads it on its own rAF and touches the DOM directly.
 *
 * The key is the effect+param pair: ever since each control got its own
 * equaliser band and its own response, each one also has its own envelope and
 * its own meter.
 */
export const effectLevels = new Map<string, number>()

/** The RAW signal (after gain, before shaping): the oscilloscope compares the two. */
export const effectRaw = new Map<string, number>()

/** The key one control's signals are indexed by. */
export const signalKey = (effectId: string, paramKey: string) => `${effectId}:${paramKey}`

/**
 * Owners that are not an effect.
 *
 * Signals are indexed by «who owns the control», and there are four kinds: an
 * effect (its own id), a node's PLACEMENT, a node's SHAPE and its TEXT. The
 * last three carry a prefix so they cannot collide with an effect id nor with
 * each other — a node always has a placement, and on top of that a shape or
 * text.
 */
export const transformOwner = (nodeId: string) => `tr:${nodeId}`
export const shapeOwner = (nodeId: string) => `sh:${nodeId}`
export const textOwner = (nodeId: string) => `tx:${nodeId}`
export const gradientOwner = (nodeId: string) => `gr:${nodeId}`
