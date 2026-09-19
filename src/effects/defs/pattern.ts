import { CRTFilter, OutlineFilter, ShockwaveFilter } from 'pixi-filters'
import { makeShader, type ShaderFilter } from '../../engine/shader'
import { DelayRingFilter, MAX_PASOS } from '../../engine/delayRing'
import { optionParam, param, type EffectDef } from '../types'

export const PATTERN_EFFECTS: EffectDef[] = [
  {
    /**
     * Caleidoscopio: parte el lienzo en N sectores y repite el primero
     * espejado. Es de los efectos que más rinden en audio-reactivo — mover el
     * número de sectores con el bombo desmonta y remonta la imagen entera.
     */
    type: 'kaleido',
    label: 'Caleidoscopio',
    category: 'Copias y simetría',
    kind: 'filter',
    params: [
      param('sides', 'Sectores', { min: 2, max: 24, step: 1, default: 6, amount: 40 }),
      param('spin', 'Giro', { min: -180, max: 180, step: 1, default: 0, amount: 30 }),
      // Desde dónde se lee el sector que se repite: acerca o aleja el motivo.
      param('zoom', 'Acercar', { min: 0.2, max: 3, step: 0.01, default: 1, amount: 25 }),
    ],
    create: () =>
      makeShader({
        name: 'kaleido',
        uniforms: { uSides: 6, uSpin: 0, uZoom: 1 },
        fragment: `
uniform float uSides;
uniform float uSpin;
uniform float uZoom;

const float TAU = 6.2831853;

void main(void) {
    vec2 p = uvToCanvas(vTextureCoord) - 0.5;

    // A polares para poder plegar el ángulo.
    float radio = length(p);
    float angulo = atan(p.y, p.x) + radians(uSpin);

    // Se pliega el ángulo dentro de UN sector y se refleja en su mitad: el
    // reflejo es lo que crea la simetría de espejo del caleidoscopio (sin él
    // sería un simple repetido en abanico).
    float sector = TAU / max(2.0, uSides);
    angulo = mod(angulo, sector);
    angulo = abs(angulo - sector * 0.5);

    vec2 leido = vec2(cos(angulo), sin(angulo)) * radio / max(0.01, uZoom) + 0.5;
    finalColor = sampleAt(canvasToUv(leido));
}`,
      }),
    apply: (f, v) => {
      const s = f as ShaderFilter
      s.set('uSides', Math.max(2, Math.round(v.sides)))
      s.set('uSpin', v.spin)
      s.set('uZoom', v.zoom)
    },
  },
  {
    /**
     * Duplicar: reparte COPIAS de la capa (o del grupo) por la mesa, desde una
     * cuadrícula exacta hasta un desparramo al azar, con el mismo mando.
     *
     * Las copias se componen de verdad, una encima de otra, en vez de plegar la
     * coordenada como haría un mosaico. Cuesta una lectura de textura por copia
     * —de ahí el tope de 36— pero es lo que permite que se SOLAPEN, giren y
     * cambien de tamaño; plegando, cada copia viviría presa en su casilla y al
     * desordenarlas se recortarían contra la casilla vecina.
     *
     * «Desorden» no es un interruptor entre dos modos sino el camino entre los
     * dos: a 0 es la cuadrícula clavada, a 1 las copias caen donde quieren, y en
     * medio hay una cuadrícula que se desarma. Es lo que hace que valga la pena
     * modularlo con el audio — la rejilla estalla con el bombo y se recompone.
     *
     * RETARDO ESCALONADO (2026-09-19, punto 4 del plan): cada columna (o fila)
     * enseña la capa como estaba un paso antes que la anterior, así que un
     * movimiento recorre las copias de izquierda a derecha. Viaja con el retardo
     * todo lo que le LLEGA a este efecto: el fotograma del vídeo y los efectos
     * que están por debajo en la cadena (los de encima se aplican después, al
     * conjunto). El pasado se guarda, no se recalcula (ver `DelayRingFilter`).
     * Como mucho `MAX_PASOS` pasos distintos: una columna más allá repite el
     * último.
     */
    type: 'duplicate',
    label: 'Duplicar',
    category: 'Copias y simetría',
    kind: 'filter',
    params: [
      param('columns', 'Columnas', { min: 1, max: 6, step: 1, default: 3, amount: 30 }),
      param('rows', 'Filas', { min: 1, max: 6, step: 1, default: 3, amount: 30 }),
      // 0 = cuadrícula exacta · 1 = cada copia donde le da la gana.
      param('scatter', 'Desorden', { min: 0, max: 1, step: 0.01, default: 0, amount: 60 }),
      // Tamaño de cada copia dentro de su hueco. Por encima de 1 se solapan.
      param('size', 'Tamaño', { min: 0.1, max: 2, step: 0.01, default: 1, amount: 30 }),
      param('spin', 'Giro', { min: -180, max: 180, step: 1, default: 0, amount: 40 }),
      // Segundos entre un paso y el siguiente. A 0 no hay retardo (y no se
      // guarda nada): es el Duplicar de siempre, con el mismo fotograma.
      param('delay', 'Retardo (s)', { min: 0, max: 1, step: 0.01, default: 0, amount: 0 }),
      optionParam(
        'delayDir',
        'El retardo va',
        [
          'Izquierda → derecha',
          'Derecha → izquierda',
          'Arriba → abajo',
          'Abajo → arriba',
          // Pedido por Hugo el 2026-09-19: con los cuatro de arriba, todas las
          // copias de una misma columna (o fila) enseñan el MISMO momento. Este
          // reparte un paso por copia, en orden de lectura, que es la cascada
          // que se espera al ver la rejilla.
          'Copia a copia',
        ],
        0,
      ),
    ],
    create: (ctx) =>
      new DelayRingFilter(
        'duplicate',
        `
uniform float uCols;
uniform float uRows;
uniform float uScatter;
uniform float uSize;
uniform float uSpin;
uniform float uSeed;
uniform float uAspect;
uniform float uRetardo;
uniform float uDir;

// Tope de copias. No es un capricho: cada copia es una lectura de textura POR
// PÍXEL, así que el coste crece con el producto de columnas por filas.
const int MAX_COPIAS = 36;

/**
 * Lee la capa en coordenadas de MESA, y nada fuera de ella.
 *
 * El corte explícito importa: sin él, una copia desplazada leería lo que haya
 * al lado en la textura del pool y arrastraría un churro en vez de terminar.
 */
vec4 leerMesa(vec2 q) {
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec4(0.0);
    return sampleAt(canvasToUv(q));
}

/**
 * Igual, pero de hace PASO pasos. Sin retardo, o con la ranura aún vacía (acaba
 * de empezar, o hubo un salto), enseña el presente: mejor una copia adelantada
 * que un hueco.
 */
vec4 leerMesaEn(vec2 q, float paso) {
    if (uRetardo < 0.5 || paso < 0.5) return leerMesa(q);
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec4(0.0);
    vec2 uv = canvasToUv(q);
    if (uv.x < uInputClamp.x || uv.y < uInputClamp.y ||
        uv.x > uInputClamp.z || uv.y > uInputClamp.w) return vec4(0.0);
    vec4 pasado = leerPasado(uv, paso);
    return pasado.a < 0.0 ? leerMesa(q) : pasado;
}

void main(void) {
    // Todo se hace en un espacio corregido por la proporción del formato. Es
    // lo que hace que una copia sea una COPIA: si se trabajara en 0..1 sobre la
    // mesa, meter el lienzo entero en una casilla lo aplastaría a la forma de
    // esa casilla, y en 16:9 con 4×2 las copias saldrían estiradas.
    vec2 forma = vec2(uAspect, 1.0);
    vec2 p = (uvToCanvas(vTextureCoord) - 0.5) * forma;

    int columnas = int(max(1.0, floor(uCols)));
    int filas = int(max(1.0, floor(uRows)));
    vec2 celda = vec2(float(columnas), float(filas));
    // Con dos enteros a mano, y no con min(): el compilador de GLSL de algunos
    // controladores no resuelve la sobrecarga entera de min y aborta con
    // "no matching overloaded function", dejando el efecto sin filtro.
    int total = columnas * filas;
    if (total > MAX_COPIAS) total = MAX_COPIAS;

    float giro = radians(uSpin);
    float escala = max(0.05, uSize);

    vec4 acumulado = vec4(0.0);

    for (int i = 0; i < MAX_COPIAS; i++) {
        if (i >= total) break;

        int fila = i / columnas;
        int columna = i - fila * columnas;

        // Sitio que le tocaría en la cuadrícula...
        vec2 enRejilla = ((vec2(float(columna), float(fila)) + 0.5) / celda - 0.5) * forma;
        // ...y sitio al azar, estable para esta copia y este efecto (la semilla
        // sale del id, así que el mismo proyecto se ve siempre igual).
        float r1 = hash21(vec2(float(i) + 1.0, uSeed * 37.0));
        float r2 = hash21(vec2(float(i) + 11.0, uSeed * 53.0));
        float r3 = hash21(vec2(float(i) + 23.0, uSeed * 71.0));
        float r4 = hash21(vec2(float(i) + 41.0, uSeed * 97.0));

        vec2 centro = mix(enRejilla, (vec2(r1, r2) - 0.5) * forma, uScatter);
        // Al desordenar, cada copia gira y cambia de tamaño por su cuenta: si
        // no, un montón de copias idénticas movidas de sitio sigue leyéndose
        // como una cuadrícula rota.
        float giroCopia = giro + (r3 - 0.5) * uScatter * 3.14159;
        float escalaCopia = escala * (1.0 + (r4 - 0.5) * uScatter * 0.8);

        // Reducción UNIFORME: la que hace que la mesa entera quepa en la
        // casilla más apretada de las dos. Encoger distinto en cada eje llenaría
        // mejor el hueco, pero deformaría la copia.
        float encoge = min(1.0 / celda.x, 1.0 / celda.y) * max(0.05, escalaCopia);

        // Del punto de la mesa a la coordenada dentro de ESTA copia.
        vec2 rel = rotate2d(p - centro, -giroCopia) / encoge;

        // Qué paso de retardo le toca a esta copia, según la dirección. El
        // último modo no va por ejes: una copia, un paso, en orden de lectura.
        float paso = uDir < 0.5 ? float(columna)
            : uDir < 1.5 ? float(columnas - 1 - columna)
            : uDir < 2.5 ? float(fila)
            : uDir < 3.5 ? float(filas - 1 - fila)
            : float(i);
        paso = min(paso, ${MAX_PASOS}.0);
        vec4 muestra = leerMesaEn(rel / forma + 0.5, paso);

        // Encima de lo acumulado, con el color ya premultiplicado.
        acumulado = muestra + acumulado * (1.0 - muestra.a);
    }

    finalColor = acumulado;
}`,
        {
          uCols: 3,
          uRows: 3,
          uScatter: 0,
          uSize: 1,
          uSpin: 0,
          uSeed: ctx.seed,
          uAspect: 1,
          uRetardo: 0,
          uDir: 0,
        },
      ),
    apply: (f, v, ctx) => {
      const s = f as DelayRingFilter
      const columnas = Math.max(1, Math.round(v.columns))
      const filas = Math.max(1, Math.round(v.rows))
      s.set('uCols', columnas)
      s.set('uRows', filas)
      s.set('uScatter', v.scatter)
      s.set('uSize', v.size)
      s.set('uSpin', v.spin)
      s.set('uSeed', ctx.seed)
      s.set('uAspect', ctx.width / ctx.height)
      const dir = Math.round(v.delayDir)
      const retardo = v.delay > 0.005
      s.set('uRetardo', retardo ? 1 : 0)
      s.set('uDir', dir)
      // Lo que tiene que guardar el anillo: tantos pasos como copias (o como
      // columnas o filas, según el modo) detrás de la primera, con el tope de
      // ranuras. Pedir menos ahorra una textura del tamaño de la capa por paso.
      s.ahora = ctx.songTime
      s.espaciado = retardo ? v.delay : 0
      const escalones = dir >= 4 ? columnas * filas : dir < 2 ? columnas : filas
      s.pasos = Math.min(MAX_PASOS, escalones - 1)
    },
  },
  {
    /**
     * Simetría: refleja la capa sobre UNA línea que se puede mover y girar.
     *
     * Es el caleidoscopio reducido a lo esencial y, por eso mismo, mucho más
     * manejable: el caleidoscopio pliega el ángulo en N sectores alrededor del
     * centro y no deja decir DÓNDE está el eje. Aquí el eje es una recta con su
     * ángulo y su desplazamiento, así que se puede colocar sobre un rasgo
     * concreto de la imagen — y girándola salen la simetría vertical, la
     * horizontal y todas las diagonales sin cambiar de efecto.
     *
     * Trabaja en un espacio corregido por la proporción del formato: sin eso,
     * un eje a 45° saldría torcido en cuanto la mesa no fuera cuadrada, y el
     * reflejo dejaría de ser perpendicular al eje.
     */
    type: 'mirror',
    label: 'Simetría',
    category: 'Copias y simetría',
    kind: 'filter',
    params: [
      // 0 = eje vertical (espejo izquierda/derecha). 90 = horizontal.
      param('angle', 'Ángulo del eje', { min: -180, max: 180, step: 1, default: 0, amount: 30 }),
      // Dónde cae el eje, en % del lado corto desde el centro.
      param('offset', 'Posición del eje', {
        min: -100,
        max: 100,
        step: 0.5,
        default: 0,
        amount: 25,
      }),
      // Qué mitad es la buena y cuál se sustituye por su reflejo.
      param('flip', 'Lado espejado', { min: 0, max: 1, step: 1, default: 0, amount: 0 }),
    ],
    create: () =>
      makeShader({
        name: 'mirror',
        uniforms: { uAngle: 0, uOffset: 0, uFlip: 0, uAspect: 1 },
        fragment: `
uniform float uAngle;
uniform float uOffset;
uniform float uFlip;
uniform float uAspect;

vec4 leerMesa(vec2 q) {
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec4(0.0);
    return sampleAt(canvasToUv(q));
}

void main(void) {
    // Espacio corregido por proporción y centrado: aquí una recta es una recta
    // y un reflejo es perpendicular de verdad.
    vec2 forma = vec2(uAspect, 1.0);
    vec2 p = (uvToCanvas(vTextureCoord) - 0.5) * forma;

    // La normal del eje. Con ángulo 0 apunta en X, o sea eje VERTICAL.
    float a = radians(uAngle);
    vec2 normal = vec2(cos(a), sin(a));

    // Distancia con signo del píxel al eje: negativa a un lado, positiva al
    // otro. Es lo único que hace falta para saber a quién hay que reflejar.
    float d = dot(p, normal) - uOffset;

    // uFlip elige qué mitad se conserva; la otra se sustituye por el reflejo
    // de la primera, restando dos veces la distancia a lo largo de la normal.
    float lado = uFlip > 0.5 ? -1.0 : 1.0;
    if (d * lado > 0.0) p -= 2.0 * d * normal;

    finalColor = leerMesa(p / forma + 0.5);
}`,
      }),
    apply: (f, v, ctx) => {
      const s = f as ShaderFilter
      s.set('uAngle', v.angle)
      // El desplazamiento va en % del lado CORTO para que el recorrido del
      // mando sea el mismo en 16:9 que en 9:16.
      s.set('uOffset', (v.offset / 100) * (Math.min(ctx.width, ctx.height) / ctx.height) * 0.5)
      s.set('uFlip', v.flip >= 0.5 ? 1 : 0)
      s.set('uAspect', ctx.width / ctx.height)
    },
  },
  {
    /** Reduce el número de niveles de color: aspecto de serigrafía o de GIF. */
    type: 'posterize',
    label: 'Posterizar',
    category: 'Color',
    kind: 'filter',
    params: [param('levels', 'Niveles', { min: 2, max: 32, step: 1, default: 6, amount: 50 })],
    create: () =>
      makeShader({
        name: 'posterize',
        uniforms: { uLevels: 6 },
        fragment: `
uniform float uLevels;

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    // Hay que des-premultiplicar antes de escalonar: si no, los píxeles medio
    // transparentes caen en un escalón que no les toca.
    vec3 rgb = c.a > 0.0 ? c.rgb / c.a : c.rgb;
    float n = max(2.0, floor(uLevels));
    rgb = floor(rgb * n) / (n - 1.0);
    finalColor = vec4(clamp(rgb, 0.0, 1.0) * c.a, c.a);
}`,
      }),
    apply: (f, v) => {
      ;(f as ShaderFilter).set('uLevels', Math.max(2, Math.round(v.levels)))
    },
  },
  {
    /** Oscurece los bordes hacia el centro. Enfoca la mirada sin tocar nada más. */
    type: 'vignette',
    label: 'Viñeta',
    category: 'Luz y sombra',
    kind: 'filter',
    params: [
      param('amount', 'Cantidad', { min: 0, max: 1, step: 0.01, default: 0.5, amount: 40 }),
      param('size', 'Tamaño', { min: 0.1, max: 1.5, step: 0.01, default: 0.75, amount: 25 }),
    ],
    create: () =>
      makeShader({
        name: 'vignette',
        uniforms: { uAmount: 0.5, uSize: 0.75 },
        fragment: `
uniform float uAmount;
uniform float uSize;

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    vec2 p = uvToCanvas(vTextureCoord) - 0.5;
    // Se mide en diagonal para que las esquinas caigan a la vez en cualquier
    // formato, y no antes en el lado largo.
    float d = length(p) / 0.7071;
    float sombra = 1.0 - uAmount * smoothstep(uSize * 0.6, uSize * 1.4, d);
    finalColor = c * sombra;
}`,
      }),
    apply: (f, v) => {
      const s = f as ShaderFilter
      s.set('uAmount', v.amount)
      s.set('uSize', v.size)
    },
  },
  {
    /** Televisor viejo: líneas de barrido, curvatura y ruido. */
    type: 'crt',
    label: 'Televisor',
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('lineWidth', 'Grosor de línea', { min: 0, max: 5, step: 0.05, default: 1 }),
      param('lineContrast', 'Marca de línea', { min: 0, max: 1, step: 0.01, default: 0.25 }),
      param('curvature', 'Curvatura', { min: 0, max: 10, step: 0.1, default: 1, amount: 25 }),
      param('noise', 'Ruido', { min: 0, max: 1, step: 0.01, default: 0.1, amount: 60 }),
    ],
    create: () => new CRTFilter(),
    apply: (f, v, ctx) => {
      const crt = f as CRTFilter
      crt.lineWidth = v.lineWidth
      crt.lineContrast = v.lineContrast
      crt.curvature = v.curvature
      crt.noise = v.noise
      // El ruido tiene que hervir con el tiempo, o se queda como una textura
      // pegada encima.
      crt.seed = ctx.time
      crt.time = ctx.time
    },
  },
  {
    /** Borde de color alrededor de lo opaco. Con capas recortadas, muy vistoso. */
    type: 'outline',
    label: 'Contorno',
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('thickness', 'Grosor', { min: 0, max: 20, step: 0.5, default: 3, amount: 60 }),
      // Tono del borde, en vueltas de la rueda de color (0 = rojo, 0.33 = verde…).
      param('hue', 'Tono', { min: 0, max: 1, step: 0.005, default: 0, amount: 40 }),
    ],
    create: () => new OutlineFilter({ thickness: 3, color: 0xffffff }),
    apply: (f, v) => {
      const out = f as OutlineFilter
      out.thickness = v.thickness
      out.color = hueToRgb(v.hue)
    },
  },
  {
    /**
     * Onda de choque que se expande desde el centro. Con la sensibilidad al
     * bombo es el efecto de "golpe" más directo que hay.
     */
    type: 'shockwave',
    label: 'Onda expansiva',
    category: 'Distorsión',
    kind: 'filter',
    params: [
      param('amplitude', 'Amplitud', { min: 0, max: 100, step: 1, default: 30, amount: 60 }),
      param('wavelength', 'Longitud', { min: 20, max: 400, step: 5, default: 160 }),
      // Píxeles por segundo a los que se abre la onda. El ciclo se deriva de
      // esto, no se pide aparte (ver abajo).
      param('speed', 'Velocidad', { min: 50, max: 2000, step: 10, default: 500, amount: 30 }),
    ],
    create: () => new ShockwaveFilter(),
    apply: (f, v, ctx) => {
      const wave = f as ShockwaveFilter
      wave.amplitude = v.amplitude
      wave.wavelength = v.wavelength
      wave.center = { x: ctx.width / 2, y: ctx.height / 2 }
      wave.speed = v.speed
      // Diagonal: es lo que tarda la onda en salir del lienzo por la esquina.
      const alcance = Math.hypot(ctx.width, ctx.height) / 2
      wave.radius = alcance
      // El ciclo se DERIVA del alcance y la velocidad. Al principio se pedía un
      // "cada N segundos" suelto, y con velocidad 500 px/s la onda cruzaba el
      // lienzo en medio segundo: durante el resto del ciclo no se veía nada y
      // el efecto parecía roto. Así siempre hay onda en pantalla.
      wave.time = ctx.time % (alcance / Math.max(1, v.speed))
    },
  },
]

/**
 * Color de la rueda (0..1) a entero 0xRRGGBB, con saturación y brillo al máximo.
 *
 * Es el HSV→RGB de manual. Ojo al `1 -`: el canal vale el COMPLEMENTO de la
 * rampa, no la rampa. Sin él, el tono sale desfasado media vuelta — el 0.5, que
 * debe ser cian, salía rojo.
 */
function hueToRgb(hue: number): number {
  const h = ((hue % 1) + 1) % 1
  const canal = (n: number) => {
    const k = (n + h * 6) % 6
    return Math.round((1 - Math.max(0, Math.min(k, 4 - k, 1))) * 255)
  }
  return (canal(5) << 16) | (canal(3) << 8) | canal(1)
}
