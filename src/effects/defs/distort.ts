import { BlurFilter } from 'pixi.js'
import {
  GlitchFilter,
  RGBSplitFilter,
  TwistFilter,
  ZoomBlurFilter,
  MotionBlurFilter,
  ReflectionFilter,
  TiltShiftFilter,
  SimplexNoiseFilter,
  GodrayFilter,
} from 'pixi-filters'
import { Point } from 'pixi.js'
import { makeShader, type ShaderFilter } from '../../engine/shader'
import { param, type EffectDef } from '../types'

/**
 * Distortion.
 *
 * Several of these were the clearest victims of the old one-knob-per-effect
 * model: glitch could only expose its displacement, and the RGB split faked a
 * diagonal from a single number because it had nowhere to put a direction.
 */
export const DISTORT_EFFECTS: EffectDef[] = [
  {
    type: 'blur',
    label: 'Difuminar',
    category: 'Desenfoque',
    kind: 'filter',
    params: [param('strength', 'Fuerza', { min: 0, max: 100, step: 0.5, default: 0 })],
    create: () => new BlurFilter(),
    apply: (f, v) => {
      ;(f as BlurFilter).strength = v.strength
    },
  },
  {
    type: 'glitch',
    label: 'Glitch',
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('offset', 'Desplazamiento', { min: 0, max: 300, step: 1, default: 0, amount: 50 }),
      // Slice count: with displacement on the kick and slices on the hats, the
      // tear reads as a real glitch instead of one shape sliding sideways.
      param('slices', 'Cortes', { min: 2, max: 40, step: 1, default: 5, amount: 30 }),
    ],
    create: () => new GlitchFilter(),
    apply: (f, v) => {
      const g = f as GlitchFilter
      g.offset = v.offset
      // Rebuilding the slice table every frame is wasteful and makes the tear
      // jitter, so it only happens when the count actually changes.
      const slices = Math.max(2, Math.round(v.slices))
      if (g.slices !== slices) g.slices = slices
    },
  },
  {
    type: 'rgbSplit',
    label: 'Separación RGB',
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('offset', 'Separación', { min: 0, max: 60, step: 0.5, default: 0, amount: 50 }),
      // Direction of the split. 0° reproduces exactly what the single-knob
      // version did (red left, blue right, green nudged down), so projects
      // built before this param look unchanged.
      param('angle', 'Dirección', { min: 0, max: 360, step: 1, default: 0, amount: 30 }),
    ],
    create: () => new RGBSplitFilter(),
    apply: (f, v) => {
      const split = f as RGBSplitFilter
      const rad = (v.angle * Math.PI) / 180
      const cos = Math.cos(rad)
      const sin = Math.sin(rad)
      const d = v.offset
      split.red = { x: -d * cos, y: -d * sin }
      split.blue = { x: d * cos, y: d * sin }
      // Green moves across the split axis, which is what keeps the fringe from
      // collapsing into a single line of colour.
      split.green = { x: -d * 0.4 * sin, y: d * 0.4 * cos }
    },
  },
  {
    type: 'twist',
    label: 'Retorcer',
    category: 'Distorsión',
    kind: 'filter',
    params: [
      param('angle', 'Giro', { min: -12, max: 12, step: 0.05, default: 0 }),
      param('radius', 'Radio', { min: 50, max: 2000, step: 10, default: 1000, amount: 20 }),
    ],
    create: () => new TwistFilter({ radius: 1000 }),
    apply: (f, v, ctx) => {
      const twist = f as TwistFilter
      twist.angle = v.angle
      twist.radius = v.radius
      // Anchored to the centre of the canvas every frame, not just at creation:
      // otherwise changing the format left the pivot at the old centre.
      twist.offset = { x: ctx.width / 2, y: ctx.height / 2 }
    },
  },
  {
    /**
     * Giro 3D: vuelca la capa sobre su eje horizontal o vertical, con perspectiva.
     *
     * Esto NO es un truco ni una aproximación: una superficie PLANA girada en el
     * espacio y proyectada con perspectiva es, matemáticamente, una homografía —
     * así que se resuelve exacta en una sola pasada. Para cada píxel de salida se
     * lanza el rayo que sale de la cámara, se corta contra el plano girado y se
     * lee la capa en ese punto. No hay geometría, ni malla, ni segundo render.
     *
     * Lo que NO hace, y conviene tenerlo claro antes de pedírselo:
     *
     *  - **No da grosor.** La capa sigue siendo infinitamente fina: de perfil
     *    (90°) desaparece, como una hoja de papel de canto. Es lo correcto.
     *  - **No sombrea.** Girar no oscurece la cara que se aleja; si se quiere ese
     *    efecto se pone un brillo por debajo, modulado por el mismo LFO.
     *  - **No entrelaza capas en profundidad.** Dos capas giradas no se cruzan
     *    una a través de la otra: cada una se compone plana en su sitio de la
     *    pila. Eso ya es un motor 3D, no un filtro.
     *
     * Pasado de 90° se ve el DORSO, y sale reflejado — que es exactamente lo que
     * hace una carta al darse la vuelta, y sale gratis de la propia matemática.
     *
     * Es el efecto que más gana con un LFO bipolar: un vaivén de −20° a +20° en
     * «Giro horizontal» es el balanceo que con la señal del sonido (que solo
     * empuja hacia un lado) no se podía expresar.
     */
    type: 'rotate3d',
    label: 'Giro 3D',
    category: 'Distorsión',
    kind: 'filter',
    params: [
      // Sobre el eje VERTICAL: la capa se va de lado, como una puerta.
      param('turn', 'Giro horizontal', { min: -180, max: 180, step: 1, default: 0, amount: 35 }),
      // Sobre el eje HORIZONTAL: se tumba hacia delante o hacia atrás.
      param('tilt', 'Giro vertical', { min: -180, max: 180, step: 1, default: 0, amount: 35 }),
      // Cuánto se nota la profundidad: 0 es casi una proyección plana (la capa
      // solo se estrecha), 100 es un gran angular con la fuga muy marcada.
      param('depth', 'Perspectiva', { min: 0, max: 100, step: 1, default: 50, amount: 0 }),
    ],
    create: () =>
      makeShader({
        name: 'rotate3d',
        uniforms: { uTurn: 0, uTilt: 0, uDepth: 0.5, uAspect: 1 },
        fragment: `
uniform float uTurn;
uniform float uTilt;
uniform float uDepth;
uniform float uAspect;

vec4 leerMesa(vec2 q) {
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec4(0.0);
    return sampleAt(canvasToUv(q));
}

void main(void) {
    // Espacio centrado y corregido por la proporción del formato: sin esto, en
    // 16:9 un giro sobre el eje vertical estrecharía la capa de forma distinta
    // que el mismo giro en 9:16, y el ángulo dejaría de significar lo mismo.
    vec2 forma = vec2(uAspect, 1.0);
    vec2 p = (uvToCanvas(vTextureCoord) - 0.5) * forma;

    float ax = radians(uTilt);
    float ay = radians(uTurn);
    float cx = cos(ax), sx = sin(ax);
    float cy = cos(ay), sy = sin(ay);

    // Las tres COLUMNAS de la rotación R = Ry·Rx, o sea dónde acaban los ejes
    // del plano. Al ser ortonormal, proyectar sobre ellas es invertirla: no hay
    // que resolver ningún sistema.
    vec3 e0 = vec3(cy, 0.0, -sy);          // el eje horizontal de la capa
    vec3 e1 = vec3(sy * sx, cx, cy * sx);  // el vertical
    vec3 n  = vec3(sy * cx, -sx, cy * cx); // su normal

    // Cámara en (0,0,d) mirando a la mesa. Cuanto más cerca, más fuga. El plano
    // sin girar está en z=0, así que a 0° la cuenta da la identidad exacta y el
    // efecto en reposo no toca un solo píxel.
    float d = mix(8.0, 1.2, clamp(uDepth, 0.0, 1.0));

    // Corte del rayo cámara→píxel contra el plano girado.
    float denom = n.z * d - n.x * p.x - n.y * p.y;
    // Denominador a cero = el rayo va paralelo al plano: se ve de canto y no hay
    // nada que pintar. Sin esta guarda saldría una división infinita y PixiJS
    // pintaría basura en toda la banda del horizonte.
    if (abs(denom) < 1e-4) { finalColor = vec4(0.0); return; }

    float t = (n.z * d) / denom;
    // t <= 0 es el trozo de plano que queda DETRÁS de la cámara. Sin descartarlo
    // aparece la imagen repetida y del revés más allá de la línea de fuga.
    if (t <= 0.0) { finalColor = vec4(0.0); return; }

    vec3 X = vec3(t * p.x, t * p.y, d * (1.0 - t));
    // Coordenadas DENTRO de la capa. Pasados los 90° esto sale negado, o sea la
    // imagen reflejada: es el dorso, y es lo que hace una carta al voltearse.
    vec2 plano = vec2(dot(X, e0), dot(X, e1));

    finalColor = leerMesa(plano / forma + 0.5);
}`,
      }),
    apply: (f, v, ctx) => {
      const s = f as ShaderFilter
      s.set('uTurn', v.turn)
      s.set('uTilt', v.tilt)
      s.set('uDepth', v.depth / 100)
      s.set('uAspect', ctx.width / ctx.height)
    },
  },
  {
    type: 'zoomBlur',
    label: 'Zoom borroso',
    category: 'Desenfoque',
    kind: 'filter',
    params: [
      param('strength', 'Fuerza', { min: 0, max: 0.6, step: 0.005, default: 0 }),
      // Radius left untouched by the blur: keeps the subject sharp while
      // everything around it streaks outwards.
      param('inner', 'Centro nítido', { min: 0, max: 800, step: 5, default: 0, amount: 30 }),
    ],
    create: () => new ZoomBlurFilter(),
    apply: (f, v, ctx) => {
      const zoom = f as ZoomBlurFilter
      zoom.strength = v.strength
      zoom.innerRadius = v.inner
      zoom.center = { x: ctx.width / 2, y: ctx.height / 2 }
    },
  },
  {
    /**
     * Calor: el aire tembloroso sobre el asfalto en verano — el «Heat
     * Distortion» de After Effects. Un campo de turbulencia ASCENDENTE desvía
     * de dónde se lee cada píxel: la imagen ondula, se arruga y sube, como
     * vista a través de aire caliente.
     *
     * La turbulencia son tres octavas de ruido de valor (sobre el `hash21` del
     * preámbulo): la grande da las ondulaciones anchas, las pequeñas el hervor
     * fino. Con una sola octava el aire parece gelatina. Son DOS campos, uno
     * por eje, derivando en direcciones distintas: un solo campo movería todos
     * los píxeles en bloque y se leería como un temblor de cámara, no como
     * remolinos.
     *
     * El reloj es el TIEMPO DE CANCIÓN, no el del motor: el efecto es una
     * función pura del instante, así que la preview coincide con el export, un
     * scrub lo recoloca y exportar dos veces da el mismo fichero — la misma
     * garantía que los LFOs. El precio: en pausa, el aire se congela, como todo
     * lo demás.
     *
     * «Agitación» y «Ascenso» entran ESTÁTICOS a propósito: la fase es t·v, no
     * la integral de v, así que modularlos con el audio daría saltos de fase en
     * cada golpe en vez de acelerar el hervor. El mando pensado para el sonido
     * es la «Intensidad», que sí escala en el sitio sin romper nada — el
     * espejismo que se agita con el bombo.
     */
    type: 'heat',
    label: 'Calor',
    category: 'Distorsión',
    kind: 'filter',
    params: [
      param('amount', 'Intensidad', { min: 0, max: 60, step: 0.5, default: 12, amount: 60 }),
      // Tamaño de los remolinos, en píxeles del formato: independiente de la
      // resolución de la preview y del 16:9 vs 9:16.
      param('size', 'Tamaño', { min: 20, max: 400, step: 1, default: 120, amount: 20 }),
      param('speed', 'Agitación', { min: 0, max: 4, step: 0.05, default: 1, amount: 0 }),
      param('rise', 'Ascenso', { min: 0, max: 3, step: 0.05, default: 1, amount: 0 }),
    ],
    create: () =>
      makeShader({
        name: 'heat',
        uniforms: { uFx: 16, uFy: 9, uAx: 0, uAy: 0, uBoil: 0, uRise: 0, uSeed: 0 },
        fragment: `
uniform float uFx;
uniform float uFy;
uniform float uAx;
uniform float uAy;
uniform float uBoil;
uniform float uRise;
uniform float uSeed;

/** Ruido de valor 0..1 con interpolación suave. */
float ruido(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

/** Tres octavas, cada una a doble frecuencia y mitad de peso. */
float turbulencia(vec2 p) {
    float s = ruido(p) * 0.5 + ruido(p * 2.03 + 17.1) * 0.25 + ruido(p * 4.01 + 47.7) * 0.125;
    return s / 0.875;
}

void main(void) {
    // Coordenada en CELDAS de turbulencia (el formato entre «Tamaño»), con la
    // semilla como desplazamiento del dominio: dos tarjetas de Calor en la
    // misma capa no hierven al unísono.
    vec2 p = uvToCanvas(vTextureCoord) * vec2(uFx, uFy) + uSeed;

    // El campo entero sube (muestrear cada vez más ABAJO del dominio hace que
    // el dibujo aparezca cada vez más arriba) mientras cada eje deriva hacia un
    // lado distinto: de ahí el remolino en vez del temblor en bloque.
    vec2 sube = vec2(0.0, uRise);
    float nx = turbulencia(p + sube + vec2(uBoil, 0.0));
    float ny = turbulencia(p + sube * 1.31 + vec2(-uBoil * 0.7, 51.3));

    // De 0..1 a −1..1: el aire empuja en los dos sentidos, no solo hacia un lado.
    vec2 desvio = (vec2(nx, ny) - 0.5) * 2.0 * vec2(uAx, uAy);

    // BORDES FIJADOS — el "Pin All Edges" del Turbulent Displace de After
    // Effects. El desvío se apaga en una rampa del ancho de su propio alcance
    // al acercarse al borde de la capa: en el borde mismo es exactamente cero.
    // Sin esto, desviar la lectura más allá del borde devuelve transparente y
    // el ENCUADRE de la capa (o de la mesa entera, si la capa la llena) sale
    // recortado y bailando — y el calor debe agitar el contenido, no el marco.
    // El alcance se pasa de fracción de mesa a la escala uv del filtro con la
    // misma parte lineal que usa canvasToUv, para restarlo contra uInputClamp.
    vec2 alcance = vec2(uAx, uAy) * uOutputTexture.xy / uInputSize.xy;
    vec2 borde = min(vTextureCoord - uInputClamp.xy, uInputClamp.zw - vTextureCoord);
    // La rampa arranca UN TEXEL por dentro (zona muerta): sin ella, el píxel
    // pegado al borde recibe un desvío infinitesimal pero no nulo, y el filtro
    // bilineal lo convierte en un parpadeo de un píxel en todo el contorno.
    vec2 rampa = clamp((borde - pixelSize()) / max(alcance, vec2(1e-5)), 0.0, 1.0);
    // Rampa LINEAL (corregido el 2026-09-19): con el smoothstep que había,
    // pasada la mitad el valor supera al lineal y el desvío llegaba a salirse
    // de la capa, abriendo huecos en el contorno con intensidades altas. Lineal,
    // el desvío nunca pasa de la distancia al borde.
    float pin = min(rampa.x, rampa.y);

    finalColor = sampleAt(canvasToUv(uvToCanvas(vTextureCoord) + desvio * pin));
}`,
      }),
    apply: (f, v, ctx) => {
      const s = f as ShaderFilter
      const size = Math.max(20, v.size)
      s.set('uFx', ctx.width / size)
      s.set('uFy', ctx.height / size)
      // La intensidad va en píxeles del formato; aquí se pasa a la fracción del
      // lienzo que espera el shader, eje a eje para no deformar los remolinos.
      s.set('uAx', v.amount / ctx.width)
      s.set('uAy', v.amount / ctx.height)
      s.set('uBoil', ctx.songTime * v.speed * 0.6)
      // El ascenso va en celdas/segundo derivado de píxeles/segundo (~60 px/s a
      // 1): remolinos pequeños suben visiblemente igual que los grandes.
      s.set('uRise', (ctx.songTime * v.rise * 60) / size)
      s.set('uSeed', ctx.seed * 97)
    },
  },

  /**
   * Onda senoidal: cada fila se desplaza en X según su altura, y cada columna
   * en Y según su posición — la bandera, el agua, la señal de vídeo que ondula.
   *
   * Pendiente desde el 2026-07-29 («Aplazado a propósito»), entró el
   * 2026-09-19. Longitudes y amplitudes en PÍXELES del formato, como «Calor»:
   * la onda mide lo mismo en la preview al 50 % que en el export, y en 16:9 que
   * en 9:16.
   *
   * El reloj es el tiempo de canción (preview = export, el scrub la recoloca).
   * «Velocidad» entra ESTÁTICA por el mismo motivo que la «Agitación» del
   * Calor: la fase es t·v, así que modularla daría saltos en cada golpe. Lo que
   * se mueve con el sonido son las amplitudes.
   */
  {
    type: 'sineWave',
    label: 'Onda senoidal',
    category: 'Distorsión',
    kind: 'filter',
    params: [
      param('ampX', 'Onda en X', { min: 0, max: 200, step: 0.5, default: 20, amount: 60 }),
      param('ampY', 'Onda en Y', { min: 0, max: 200, step: 0.5, default: 0, amount: 0 }),
      param('length', 'Largo de onda', { min: 8, max: 1000, step: 1, default: 160, amount: 20 }),
      param('speed', 'Velocidad', { min: -4, max: 4, step: 0.05, default: 0.5, amount: 0 }),
    ],
    create: () =>
      makeShader({
        name: 'sineWave',
        uniforms: { uAx: 0, uAy: 0, uKx: 1, uKy: 1, uFase: 0 },
        fragment: `
uniform float uAx;
uniform float uAy;
uniform float uKx;
uniform float uKy;
uniform float uFase;

void main(void) {
    vec2 c = uvToCanvas(vTextureCoord);
    // X depende de la ALTURA y Y de la posición horizontal: es lo que dibuja
    // la onda. Con las dos amplitudes a la vez sale el agua.
    vec2 desvio = vec2(
        sin(c.y * uKy + uFase) * uAx,
        sin(c.x * uKx + uFase * 1.13) * uAy
    );
    // Bordes fijados, como en «Calor»: la onda mueve el contenido, no el marco
    // de la capa. La rampa es LINEAL a propósito: así el desvío nunca pasa de
    // la distancia al borde. Con el smoothstep del Calor, a partir de la mitad
    // de la rampa se pasa, y una onda —que llega a su amplitud máxima una y
    // otra vez— leía fuera de la capa y dejaba huecos en el contorno.
    vec2 alcance = vec2(uAx, uAy) * uOutputTexture.xy / uInputSize.xy;
    vec2 borde = min(vTextureCoord - uInputClamp.xy, uInputClamp.zw - vTextureCoord);
    vec2 rampa = clamp((borde - pixelSize()) / max(alcance, vec2(1e-5)), 0.0, 1.0);
    float pin = min(rampa.x, rampa.y);
    finalColor = sampleAt(canvasToUv(c + desvio * pin));
}`,
      }),
    apply: (f, v, ctx) => {
      const s = f as ShaderFilter
      const largo = Math.max(8, v.length)
      // El shader trabaja en fracción de mesa (0..1): se pasan las amplitudes
      // y los números de onda eje a eje para que la onda no se deforme.
      s.set('uAx', v.ampX / ctx.width)
      s.set('uAy', v.ampY / ctx.height)
      s.set('uKx', (2 * Math.PI * ctx.width) / largo)
      s.set('uKy', (2 * Math.PI * ctx.height) / largo)
      s.set('uFase', ctx.songTime * v.speed * 2 * Math.PI)
    },
  },

  /**
   * Desenfoque de movimiento: la imagen se arrastra en UNA dirección.
   *
   * Va en fuerza + ángulo, no en desplazamiento X e Y — la misma decisión que
   * ya se tomó con la Sombra paralela, y por el mismo motivo: un barrido se
   * piensa como «hacia dónde», y con dos ejes hay que resolver a mano una
   * trigonometría cada vez que quieres girarlo sin cambiar la fuerza.
   */
  {
    type: 'motionBlur',
    label: 'Desenfoque de movimiento',
    category: 'Desenfoque',
    kind: 'filter',
    params: [
      param('strength', 'Fuerza', { min: 0, max: 80, step: 1, default: 20, amount: 70 }),
      param('angle', 'Ángulo', { min: 0, max: 360, step: 1, default: 0, amount: 30 }),
    ],
    create: () => new MotionBlurFilter(),
    apply: (f, v) => {
      const s = f as MotionBlurFilter
      const rad = (v.angle * Math.PI) / 180
      s.velocityX = Math.cos(rad) * v.strength
      s.velocityY = Math.sin(rad) * v.strength
    },
  },

  /**
   * Reflejo: la mitad de abajo se convierte en el reflejo ondulado de la de
   * arriba, como el agua.
   *
   * El reloj es `songTime` y no el del motor, así que la onda es función pura
   * del instante de la canción: la preview coincide con el export y un scrub la
   * recoloca (la misma regla que «Calor» y «Película antigua»).
   */
  {
    type: 'reflection',
    label: 'Reflejo',
    category: 'Distorsión',
    kind: 'filter',
    params: [
      param('boundary', 'Horizonte', { min: 0, max: 1, step: 0.01, default: 0.5, amount: 20 }),
      param('amplitude', 'Onda', { min: 0, max: 60, step: 0.5, default: 12, amount: 60 }),
      param('wavelength', 'Largo de onda', { min: 4, max: 200, step: 1, default: 40, amount: 30 }),
      // A 1 el reflejo se dibuja del revés (un espejo de verdad); a 0 se repite
      // la imagen tal cual, que sirve para bucles de tira.
      param('mirror', 'Espejo', { min: 0, max: 1, step: 1, default: 1, amount: 0 }),
    ],
    create: () => new ReflectionFilter(),
    apply: (f, v, ctx) => {
      const s = f as ReflectionFilter
      s.boundary = v.boundary
      s.amplitude = [0, v.amplitude]
      s.waveLength = [v.wavelength * 0.75, v.wavelength]
      s.mirror = v.mirror >= 0.5
      s.time = ctx.songTime
    },
  },

  /**
   * Maqueta (tilt-shift): una franja nítida y el resto desenfocado, que es lo
   * que hace que una escena real parezca de juguete.
   *
   * La franja se describe con «Posición» y «Grosor» en vez de con los dos
   * puntos que pide el filtro: los puntos van en píxeles del lienzo, así que
   * cambiar de formato movería la franja de sitio. Aquí se recalculan contra el
   * tamaño de la mesa en cada fotograma, como ya hacen los efectos anclados al
   * centro.
   */
  {
    type: 'tiltShift',
    label: 'Maqueta',
    category: 'Desenfoque',
    kind: 'filter',
    params: [
      param('blur', 'Desenfoque', { min: 0, max: 200, step: 1, default: 60, amount: 50 }),
      param('position', 'Posición', { min: 0, max: 1, step: 0.01, default: 0.5, amount: 40 }),
      param('thickness', 'Grosor', { min: 0.01, max: 1, step: 0.01, default: 0.25, amount: 40 }),
    ],
    create: () => new TiltShiftFilter(),
    apply: (f, v, ctx) => {
      const s = f as TiltShiftFilter
      s.blur = v.blur
      const centro = v.position * ctx.height
      const medio = (v.thickness * ctx.height) / 2
      s.start = new Point(0, centro - medio)
      s.end = new Point(ctx.width, centro + medio)
    },
  },

  /**
   * Ruido simplex: nubes orgánicas que empujan el color.
   *
   * `offsetZ` es la tercera dimensión del ruido: moverla con el instante de
   * canción hace que las nubes se deformen sin desplazarse, que es lo que
   * distingue esto de arrastrar una textura por la pantalla.
   */
  {
    type: 'simplexNoise',
    label: 'Ruido simplex',
    category: 'Distorsión',
    kind: 'filter',
    params: [
      param('strength', 'Fuerza', { min: 0, max: 1, step: 0.01, default: 0.5, amount: 60 }),
      param('scale', 'Tamaño', { min: 1, max: 60, step: 0.5, default: 10, amount: 40 }),
      param('speed', 'Deriva', { min: 0, max: 4, step: 0.05, default: 0.5, amount: 20 }),
    ],
    create: () => new SimplexNoiseFilter(),
    apply: (f, v, ctx) => {
      const s = f as SimplexNoiseFilter
      s.strength = v.strength
      s.noiseScale = v.scale
      // Igual que en «Calor»: la deriva entra ESTÁTICA de fábrica porque la
      // fase es `t · v` y no la integral de `v` — modularla con el audio daría
      // un salto de fase en cada golpe. El mando para el sonido es la fuerza.
      s.offsetZ = ctx.songTime * v.speed
    },
  },

  /**
   * Rayos de sol atravesando la escena.
   *
   * `gain` y `lacunarity` son los dos que cambian el carácter: el primero,
   * cuánta luz pasa; el segundo, si son pocos rayos anchos o muchos finos.
   * Reloj de canción, como el resto de los animados.
   */
  {
    type: 'godray',
    label: 'Rayos de sol',
    category: 'Luz y sombra',
    kind: 'filter',
    params: [
      param('gain', 'Intensidad', { min: 0, max: 1, step: 0.01, default: 0.5, amount: 70 }),
      param('angle', 'Ángulo', { min: -60, max: 60, step: 1, default: 30, amount: 30 }),
      param('detail', 'Detalle', { min: 1, max: 5, step: 0.05, default: 2.5, amount: 30 }),
      param('alpha', 'Opacidad', { min: 0, max: 1, step: 0.01, default: 1, amount: 40 }),
    ],
    create: () => new GodrayFilter(),
    apply: (f, v, ctx) => {
      const s = f as GodrayFilter
      s.gain = v.gain
      s.angle = v.angle
      s.lacunarity = v.detail
      s.alpha = v.alpha
      s.time = ctx.songTime
    },
  },
]
