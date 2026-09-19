import { DelayRingFilter, MAX_PASOS } from '../../engine/delayRing'
import type { ShaderFilter } from '../../engine/shader'
import { optionParam, param, type EffectDef } from '../types'

/**
 * Desplazamiento de tiempo con un mapa (nota de Hugo, 2026-09-19).
 *
 * Es el *time displacement* de After Effects: un mapa en blanco y negro dice,
 * PÍXEL A PÍXEL, de qué momento se lee la imagen. Donde el mapa es negro se ve
 * el presente y donde es blanco, lo de hace un rato, así que la imagen se
 * arrastra, se derrite o se barre según la forma del mapa.
 *
 * El pasado sale del mismo sitio que en «Duplicar»: el anillo de retardo
 * (`engine/delayRing.ts`) guarda la ENTRADA de este filtro cada `paso` segundos
 * de canción. Por eso el retraso máximo son nueve pasos: más allá habría que
 * guardar más texturas del tamaño de la capa.
 *
 * El mapa no es un fichero: se genera aquí (lineal, radial, diagonal, ruido) o
 * es la propia imagen. Así todos sus mandos —ángulo, escala, cantidad— son
 * mandos normales y **reaccionan al sonido**, que es justo lo que pedía la
 * nota; un mapa importado sería una imagen quieta.
 */
export const TIME_DISPLACE_EFFECTS: EffectDef[] = [
  {
    type: 'timeDisplace',
    label: 'Desplazamiento de tiempo',
    category: 'Tiempo y rastro',
    kind: 'filter',
    params: [
      optionParam(
        'map',
        'Mapa',
        ['Degradado lineal', 'Radial', 'Diagonal', 'Ruido', 'La propia imagen'],
        0,
      ),
      // Segundos de retraso de lo más blanco del mapa. El anillo guarda un paso
      // por cada división, así que esto es lo que separa una captura de otra.
      param('delay', 'Retraso (s)', { min: 0.02, max: 0.5, step: 0.01, default: 0.12, amount: 40 }),
      param('steps', 'Escalones', { min: 1, max: MAX_PASOS, step: 1, default: MAX_PASOS, amount: 40 }),
      param('angle', 'Dirección', { min: 0, max: 360, step: 1, default: 0, amount: 50 }),
      param('scale', 'Escala del mapa', { min: 0.2, max: 6, step: 0.05, default: 1, amount: 50 }),
      param('invert', 'Invertir el mapa', { min: 0, max: 1, step: 0.01, default: 0, amount: 30 }),
      // Con la mezcla a menos de 1, el presente se ve por encima del pasado: es
      // la diferencia entre un barrido duro y una estela suave.
      param('mix', 'Mezcla', { min: 0, max: 1, step: 0.01, default: 1, amount: 30 }),
    ],
    create: () =>
      new DelayRingFilter(
        'timeDisplace',
        `
uniform float uMapa;
uniform float uPasos;
uniform float uDirX;
uniform float uDirY;
uniform float uEscala;
uniform float uInvertir;
uniform float uMezcla;
uniform float uAspect;

/** Ruido suave: el mismo valor en el mismo sitio, interpolado entre celdas. */
float ruido(vec2 p) {
    vec2 celda = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(celda);
    float b = hash21(celda + vec2(1.0, 0.0));
    float c = hash21(celda + vec2(0.0, 1.0));
    float d = hash21(celda + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

/** El mapa, de 0 (presente) a 1 (lo más antiguo). */
float mapaEn(vec2 uv, vec4 aqui) {
    // En espacio de MESA y corregido por la proporción: si no, el degradado
    // diagonal saldría con distinta inclinación en 16:9 que en 1:1.
    vec2 p = (uvToCanvas(uv) - 0.5) * vec2(uAspect, 1.0);
    float v;
    if (uMapa < 0.5) {
        // Lineal en la dirección elegida, normalizado para que cruce la mesa.
        v = dot(p, vec2(uDirX, uDirY)) * uEscala + 0.5;
    } else if (uMapa < 1.5) {
        v = length(p) * 2.0 * uEscala;
    } else if (uMapa < 2.5) {
        v = (p.x * uDirX + p.y * uDirY + p.x * uDirY - p.y * uDirX) * uEscala + 0.5;
    } else if (uMapa < 3.5) {
        v = ruido(p * 4.0 * uEscala + vec2(uDirX, uDirY) * 8.0);
    } else {
        // La propia imagen: lo claro se retrasa y lo oscuro se queda. Es el uso
        // clásico del efecto, y el que da el aspecto de imagen derretida.
        v = dot(aqui.rgb, vec3(0.299, 0.587, 0.114)) * uEscala;
    }
    v = clamp(v, 0.0, 1.0);
    return mix(v, 1.0 - v, clamp(uInvertir, 0.0, 1.0));
}

void main(void) {
    vec4 ahora = sampleAt(vTextureCoord);
    float m = mapaEn(vTextureCoord, ahora);
    float paso = m * uPasos;

    // Entre dos capturas, mezcladas: con el salto en seco se ven las bandas del
    // anillo, y esto no cuesta nada porque las dos texturas ya están atadas.
    float bajo = floor(paso);
    float alto = min(bajo + 1.0, uPasos);
    float u = paso - bajo;
    vec4 a = bajo < 0.5 ? ahora : leerPasado(vTextureCoord, bajo);
    vec4 b = alto < 0.5 ? ahora : leerPasado(vTextureCoord, alto);
    // Mientras el anillo se llena (o tras un salto) esa ranura no tiene nada:
    // se enseña el presente, como en «Duplicar».
    if (a.a < 0.0) a = ahora;
    if (b.a < 0.0) b = ahora;

    finalColor = mix(ahora, mix(a, b, u), clamp(uMezcla, 0.0, 1.0));
}`,
        {
          uMapa: 0,
          uPasos: MAX_PASOS,
          uDirX: 1,
          uDirY: 0,
          uEscala: 1,
          uInvertir: 0,
          uMezcla: 1,
          uAspect: 1,
        },
      ) as unknown as ShaderFilter,
    apply: (f, v, ctx) => {
      const s = f as unknown as DelayRingFilter
      const pasos = Math.max(1, Math.min(MAX_PASOS, Math.round(v.steps)))
      const a = (v.angle * Math.PI) / 180
      s.set('uMapa', Math.round(v.map))
      s.set('uPasos', pasos)
      s.set('uDirX', Math.cos(a))
      s.set('uDirY', Math.sin(a))
      s.set('uEscala', v.scale)
      s.set('uInvertir', v.invert)
      s.set('uMezcla', v.mix)
      s.set('uAspect', ctx.width / ctx.height)
      // Lo que el anillo tiene que guardar: `pasos` capturas separadas por el
      // retraso, que es lo que reparte el mapa entre el presente y lo antiguo.
      s.ahora = ctx.songTime
      s.espaciado = v.delay
      s.pasos = pasos
    },
  },
]
