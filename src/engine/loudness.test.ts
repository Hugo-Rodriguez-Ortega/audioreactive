import { describe, expect, it } from 'vitest'
import { integratedLufs, autoGainDb, LUFS_REFERENCIA } from './loudness'

/**
 * The tests are RELATIVE on purpose: they check differences between
 * measurements, not that a tone gives an exact number.
 *
 * The standard's absolute calibration is defined over the channels of a stereo
 * mix and here it is measured over the mono mixdown, so any exact value
 * hardcoded would be fixing that approximation's bias instead of the property
 * that matters. And the property that matters is exactly relative: that two
 * tracks of different volume end up reacting alike.
 */

const RATE = 44100

/** A sine wave of `freq` Hz, `seconds` seconds and amplitude `amp`. */
function sine(freq: number, seconds: number, amp = 0.5, rate = RATE) {
  const out = new Float32Array(Math.round(seconds * rate))
  for (let i = 0; i < out.length; i++) {
    out[i] = amp * Math.sin((2 * Math.PI * freq * i) / rate)
  }
  return out
}

describe('integratedLufs', () => {
  it('la mitad de amplitud son 6 dB menos', () => {
    // The relationship any self-respecting level measurement has to satisfy, and
    // the one that guarantees normalising two tracks leaves them at the same
    // level.
    const fuerte = integratedLufs(sine(1000, 3, 0.5), RATE)
    const flojo = integratedLufs(sine(1000, 3, 0.25), RATE)
    expect(fuerte - flojo).toBeCloseTo(6.02, 1)
  })

  it('un grave mide menos que un medio de la misma amplitud', () => {
    // It is what the K-weighting contributes and the reason for implementing it
    // instead of measuring plain power: a track with a lot of kick does NOT
    // sound as loud as its raw energy says. Without this, a bass-heavy track
    // would already be considered fairly loud and would have gain taken away
    // precisely where the user wants reaction. The real difference is ~2.4 dB:
    // the weighting tips the scales, it does not overturn them. The high-pass is
    // centred at 38 Hz and at 60 Hz it has barely started working; the bulk of
    // the difference comes from the high-frequency shelf.
    const grave = integratedLufs(sine(60, 3, 0.5), RATE)
    const medio = integratedLufs(sine(1000, 3, 0.5), RATE)
    expect(medio).toBeGreaterThan(grave + 1.5)
  })

  it('un retumbe por debajo de lo audible sí se descarta a lo bruto', () => {
    // Where the high-pass really works: 20 Hz is felt in the chest but not heard
    // as volume, and must not count as the track sounding loud.
    const retumbe = integratedLufs(sine(20, 3, 0.5), RATE)
    const medio = integratedLufs(sine(1000, 3, 0.5), RATE)
    expect(medio).toBeGreaterThan(retumbe + 10)
  })

  it('un agudo mide MÁS que un medio de la misma amplitud', () => {
    // The weighting's other half: the high-frequency shelf.
    const agudo = integratedLufs(sine(6000, 3, 0.5), RATE)
    const medio = integratedLufs(sine(1000, 3, 0.5), RATE)
    expect(agudo).toBeGreaterThan(medio)
  })

  it('una intro en silencio no baja la medida', () => {
    // This is what the gates are for. Without them, the same track with thirty
    // seconds of silence in front would measure much lower, would be given more
    // gain and would react differently — because of an editing decision, not
    // because of its sound.
    const tono = sine(1000, 3, 0.5)
    const conSilencio = new Float32Array(RATE * 3 + tono.length)
    conSilencio.set(tono, RATE * 3)

    expect(integratedLufs(conSilencio, RATE)).toBeCloseTo(integratedLufs(tono, RATE), 0)
  })

  it('el silencio no tiene sonoridad', () => {
    expect(integratedLufs(new Float32Array(RATE * 2), RATE)).toBe(-Infinity)
  })

  it('una pista más corta que un bloque no revienta', () => {
    expect(integratedLufs(sine(1000, 0.1), RATE)).toBe(-Infinity)
  })

  it('no depende de la frecuencia de muestreo', () => {
    // The standard's coefficients are published for 48 kHz. Copying them as they
    // are to 44.1 kHz shifts both filters, and then two files of the same track
    // at different rates would measure differently. They are derived for the real
    // rate precisely so this holds.
    const a = integratedLufs(sine(1000, 3, 0.5, 44100), 44100)
    const b = integratedLufs(sine(1000, 3, 0.5, 48000), 48000)
    expect(Math.abs(a - b)).toBeLessThan(0.1)
  })

  it('no toca las muestras que recibe', () => {
    // The worker keeps the samples between calls and shares them with the
    // spectrogram: if the K-weighting filtered them in place, the next analysis
    // would come out of already wrecked audio.
    const original = sine(1000, 1, 0.5)
    const copia = new Float32Array(original)
    integratedLufs(original, RATE)
    expect(original).toEqual(copia)
  })
})

describe('autoGainDb', () => {
  it('normaliza dos pistas de volumen distinto al mismo nivel', () => {
    // THE property of the whole block: a preset tuned with one track has to work
    // with another. It is measured, corrected, and both end up in the same
    // place.
    const fuerte = integratedLufs(sine(1000, 3, 0.5), RATE)
    const flojo = integratedLufs(sine(1000, 3, 0.15), RATE)

    expect(fuerte - flojo).toBeGreaterThan(9) // they really are different
    expect(fuerte + autoGainDb(fuerte)).toBeCloseTo(flojo + autoGainDb(flojo), 1)
  })

  it('más allá del tope, la corrección se queda a medias A PROPÓSITO', () => {
    // Two tracks more than 12 dB apart do NOT end up at the same level, and it
    // is right that they do not: bringing a nearly silent track up to the
    // reference raises its noise floor with it and turns the modulation signal
    // into a constant tremble. Better to fall short and let the user raise the
    // control's gain if they really want to.
    const fuerte = integratedLufs(sine(1000, 3, 0.5), RATE)
    const mudo = integratedLufs(sine(1000, 3, 0.02), RATE)

    expect(fuerte - mudo).toBeGreaterThan(12)
    expect(autoGainDb(mudo)).toBe(12)
    expect(fuerte + autoGainDb(fuerte)).toBeGreaterThan(mudo + autoGainDb(mudo))
  })

  it('deja una pista ya en la referencia como está', () => {
    expect(autoGainDb(LUFS_REFERENCIA)).toBeCloseTo(0, 6)
  })

  it('no corrige más de 12 dB', () => {
    // With no cap, a nearly silent track would ask for an enormous correction
    // and what would rise is its noise floor: the modulation signal would go from
    // following the music to trembling constantly.
    expect(autoGainDb(-80)).toBe(12)
    expect(autoGainDb(10)).toBe(-12)
  })

  it('sin medida, no corrige', () => {
    expect(autoGainDb(-Infinity)).toBe(0)
  })
})
