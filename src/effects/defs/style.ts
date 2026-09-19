import { NoiseFilter } from 'pixi.js'
import {
  PixelateFilter,
  DotFilter,
  DropShadowFilter,
  AdvancedBloomFilter,
  GlowFilter,
  OldFilmFilter,
  AsciiFilter,
  KawaseBlurFilter,
  EmbossFilter,
} from 'pixi-filters'
import { makeShader, type ShaderFilter } from '../../engine/shader'
import { colorParam, param, unpackRgb, type EffectDef } from '../types'

/** Texture and grain. */
export const STYLE_EFFECTS: EffectDef[] = [
  {
    type: 'pixelate',
    label: 'Pixelar',
    category: 'Textura y señal',
    kind: 'filter',
    params: [param('size', 'Tamaño', { min: 1, max: 200, step: 1, default: 1 })],
    create: () => new PixelateFilter(),
    apply: (f, v) => {
      ;(f as PixelateFilter).size = v.size
    },
  },
  {
    type: 'noise',
    label: 'Granulado',
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('amount', 'Intensidad', { min: 0, max: 1, step: 0.01, default: 0, amount: 50 }),
    ],
    // The seed is fixed per effect so the grain stays still instead of boiling
    // like a detuned TV — and, being derived from the effect id, it is the same
    // on every load, which is what makes the project render identically twice.
    create: (ctx) => {
      const f = new NoiseFilter()
      f.seed = ctx.seed
      return f
    },
    apply: (f, v) => {
      ;(f as NoiseFilter).noise = v.amount
    },
  },
  {
    /**
     * Median: por cada píxel, la MEDIANA de sus nueve vecinos.
     *
     * No es un difuminado, y la diferencia es justo lo que se le pide. Un
     * difuminado promedia, así que funde todo por igual y se lleva los bordes
     * por delante. La mediana ELIGE un valor que ya existía en el vecindario:
     * unifica las zonas parecidas en manchas planas y deja los bordes en su
     * sitio. De ahí el acabado entre pintura y plástico, y de ahí que sirva para
     * limpiar el ruido o el granulado de otro efecto sin desenfocar la imagen.
     *
     * Se calcula con una RED DE ORDENACIÓN, no ordenando los nueve valores: solo
     * hacen falta las comparaciones que llevan al del medio, y cada `min`/`max`
     * de GLSL trabaja sobre los cuatro canales a la vez. Ordenar de verdad
     * costaría el triple para tirar ocho de los nueve resultados.
     *
     * «Extensión» separa los puntos que se muestrean en vez de añadir más: el
     * efecto se agranda sin pasar de nueve lecturas de textura por píxel, que es
     * lo que de verdad cuesta aquí. A cambio, muy abierto deja de parecer una
     * mediana y empieza a parecer un mosaico deshecho — que también sirve.
     */
    type: 'median',
    label: 'Median',
    category: 'Desenfoque',
    kind: 'filter',
    params: [
      param('spread', 'Extensión', { min: 1, max: 12, step: 0.5, default: 1, amount: 30 }),
    ],
    create: () =>
      makeShader({
        name: 'median',
        uniforms: { uSpread: 1 },
        fragment: `
uniform float uSpread;

/** Deja el menor en \`a\` y el mayor en \`b\`, canal por canal. */
void orden(inout vec4 a, inout vec4 b) {
    vec4 t = min(a, b);
    b = max(a, b);
    a = t;
}

void main(void) {
    vec2 paso = pixelSize() * max(1.0, uSpread);

    // Los nueve vecinos, DESENROLLADOS a mano. No es por gusto: rellenarlos con
    // un bucle y un contador propio no compila — el índice de un array solo
    // puede ser una constante o una variable de bucle ("Index expression can
    // only contain const or loop symbols"), y el fallo llega como un
    // "Could not initialize shader" que no dice dónde está el problema.
    vec4 v[9];
    v[0] = sampleAt(vTextureCoord + vec2(-1.0, -1.0) * paso);
    v[1] = sampleAt(vTextureCoord + vec2( 0.0, -1.0) * paso);
    v[2] = sampleAt(vTextureCoord + vec2( 1.0, -1.0) * paso);
    v[3] = sampleAt(vTextureCoord + vec2(-1.0,  0.0) * paso);
    v[4] = sampleAt(vTextureCoord);
    v[5] = sampleAt(vTextureCoord + vec2( 1.0,  0.0) * paso);
    v[6] = sampleAt(vTextureCoord + vec2(-1.0,  1.0) * paso);
    v[7] = sampleAt(vTextureCoord + vec2( 0.0,  1.0) * paso);
    v[8] = sampleAt(vTextureCoord + vec2( 1.0,  1.0) * paso);

    // Red de ordenación parcial de nueve elementos: cada bloque va descartando
    // los extremos que ya no pueden ser la mediana, hasta que la tiene v[4]. Son
    // 19 comparaciones en vez de las ~36 de ordenar los nueve para tirar ocho.
    //
    // Es la construcción clásica de McGuire y NO se puede reordenar a ojo: da un
    // resultado plausible pero equivocado, y a simple vista se parece bastante a
    // una mediana. Está comprobada contra una mediana de verdad, píxel a píxel.
    orden(v[0], v[3]); orden(v[1], v[4]); orden(v[2], v[5]);
    orden(v[0], v[1]); orden(v[0], v[2]);
    orden(v[4], v[5]); orden(v[3], v[5]);

    orden(v[1], v[2]); orden(v[3], v[4]);
    orden(v[1], v[3]); orden(v[1], v[6]);
    orden(v[4], v[6]); orden(v[2], v[6]);

    orden(v[2], v[3]); orden(v[4], v[7]);
    orden(v[2], v[4]); orden(v[3], v[7]);

    orden(v[4], v[8]); orden(v[3], v[8]);
    orden(v[3], v[4]);

    finalColor = v[4];
}`,
      }),
    apply: (f, v) => {
      ;(f as ShaderFilter).set('uSpread', v.spread)
    },
  },
  {
    type: 'edges',
    label: 'Buscar trazados',
    category: 'Textura y señal',
    kind: 'filter',
    params: [param('strength', 'Intensidad', { min: 0, max: 8, step: 0.05, default: 1 })],
    // Sobel: deja los trazados (bordes) en blanco sobre negro.
    create: () =>
      makeShader({
        name: 'edges',
        uniforms: { uStrength: 1 },
        fragment: `
uniform float uStrength;

float lumaAt(vec2 uv) { return lumaOf(texture(uTexture, uv)); }

void main(void) {
    vec2 px = pixelSize();
    float tl = lumaAt(vTextureCoord + vec2(-px.x, -px.y));
    float t  = lumaAt(vTextureCoord + vec2( 0.0,  -px.y));
    float tr = lumaAt(vTextureCoord + vec2( px.x, -px.y));
    float l  = lumaAt(vTextureCoord + vec2(-px.x,  0.0));
    float r  = lumaAt(vTextureCoord + vec2( px.x,  0.0));
    float bl = lumaAt(vTextureCoord + vec2(-px.x,  px.y));
    float b  = lumaAt(vTextureCoord + vec2( 0.0,   px.y));
    float br = lumaAt(vTextureCoord + vec2( px.x,  px.y));

    float gx = (tl + 2.0 * l + bl) - (tr + 2.0 * r + br);
    float gy = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br);
    float g = clamp(sqrt(gx * gx + gy * gy) * uStrength, 0.0, 1.0);

    float a = texture(uTexture, vTextureCoord).a;
    finalColor = vec4(vec3(g) * a, a);
}`,
      }),
    apply: (f, v) => {
      ;(f as ShaderFilter).set('uStrength', v.strength)
    },
  },
  {
    type: 'dot',
    label: 'Semitono',
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('grain', 'Grano', { min: 0.3, max: 4, step: 0.01, default: 1 }),
      // Second knob, unreachable under the old one-param-per-effect model: the
      // screen angle is what separates a print halftone from a plain dot grid.
      param('angle', 'Ángulo de trama', { min: 0, max: 90, step: 0.5, default: 5 }),
    ],
    create: () => new DotFilter(),
    apply: (f, v) => {
      const dot = f as DotFilter
      dot.scale = v.grain
      dot.angle = v.angle
    },
  },
  {
    /**
     * Relieve: bisel e iluminación sobre EL CONTENIDO de la capa, no sobre su
     * rectángulo. La imagen se trata como un terreno cuya altura es el alfa
     * (más el brillo, si se sube «Interior»), se saca la pendiente y se ilumina
     * con una luz direccional: la cara que mira a la luz se aclara, la opuesta
     * se oscurece. En un PNG recortado el bisel nace en la SILUETA — que es
     * exactamente lo pedido: el relieve sigue al dibujo, no al lienzo.
     *
     * Y como la altura sale de lo que LLEGA por la cadena, un «Quitar blancos»
     * o un «Umbral» por debajo cambian dónde está el borde: el bisel se recoloca
     * solo sobre el recorte nuevo. Con «Interior» a más de 0, la textura de
     * dentro también bulta — eso es la parte "emboss" del efecto.
     *
     * La pendiente se mide con un Sobel cuyos puntos se separan con «Tamaño»,
     * el mismo truco que la «Extensión» de Median: el bisel se ensancha sin
     * pasar de ocho lecturas extra. Su límite honesto: no es un bisel por campo
     * de distancias, así que a partir de ~20 px de tamaño el filo se ablanda en
     * vez de seguir creciendo como en Photoshop.
     *
     * «Luz» es la dirección DE DONDE VIENE: 0° derecha, 90° arriba, 120° la
     * esquina superior izquierda de Photoshop. Entra estática, pero girarla con
     * un LFO lento es una fuente de luz dando vueltas alrededor del contenido.
     *
     * El COLOR del relieve se elige, como en el bisel de Photoshop: uno para la
     * cara iluminada y otro para la sombra. Con blanco y negro (el default) es
     * el relieve clásico; con un dorado y un azul oscuro, metal caldeado. Los
     * defaults reproducen exactamente lo que hacía el efecto antes de tener
     * color, así que un proyecto guardado no cambia.
     */
    type: 'bevel',
    label: 'Relieve',
    category: 'Luz y sombra',
    kind: 'filter',
    params: [
      param('size', 'Tamaño', { min: 1, max: 24, step: 0.5, default: 6, amount: 30 }),
      param('strength', 'Intensidad', { min: 0, max: 2, step: 0.01, default: 1, amount: 50 }),
      param('angle', 'Luz', { min: 0, max: 360, step: 1, default: 120, amount: 0 }),
      param('interior', 'Interior', { min: 0, max: 1, step: 0.01, default: 0.35, amount: 30 }),
      colorParam('light', 'Color luz', 0xffffff),
      colorParam('shadow', 'Color sombra', 0x000000),
    ],
    create: () =>
      makeShader({
        name: 'bevel',
        uniforms: {
          uSize: 6,
          uStrength: 1,
          uLx: -0.5,
          uLy: -0.866,
          uInterior: 0.35,
          uHr: 1,
          uHg: 1,
          uHb: 1,
          uSr: 0,
          uSg: 0,
          uSb: 0,
        },
        fragment: `
uniform float uSize;
uniform float uStrength;
uniform float uLx;
uniform float uLy;
uniform float uInterior;
uniform float uHr;
uniform float uHg;
uniform float uHb;
uniform float uSr;
uniform float uSg;
uniform float uSb;

/**
 * Altura del terreno en un punto: manda el alfa, y el brillo añade el relieve
 * interior. El color premultiplicado juega A FAVOR: c.rgb ya viene multiplicado
 * por el alfa, así que fuera de la silueta la altura es 0 sin ningún caso
 * especial, y \`sampleAt\` devuelve 0 fuera del trozo de textura.
 */
float altura(vec2 uv) {
    vec4 c = sampleAt(uv);
    return c.a + uInterior * dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
}

void main(void) {
    vec4 c = texture(uTexture, vTextureCoord);
    vec2 d = pixelSize() * uSize;

    // Gradiente de la altura por Sobel, con los ocho vecinos separados uSize
    // píxeles. Desenrollado como en Median: indexar un array con un contador
    // propio no compila en GLSL.
    float h00 = altura(vTextureCoord + vec2(-d.x, -d.y));
    float h10 = altura(vTextureCoord + vec2( 0.0, -d.y));
    float h20 = altura(vTextureCoord + vec2( d.x, -d.y));
    float h01 = altura(vTextureCoord + vec2(-d.x,  0.0));
    float h21 = altura(vTextureCoord + vec2( d.x,  0.0));
    float h02 = altura(vTextureCoord + vec2(-d.x,  d.y));
    float h12 = altura(vTextureCoord + vec2( 0.0,  d.y));
    float h22 = altura(vTextureCoord + vec2( d.x,  d.y));
    vec2 g = vec2(
        (h20 + 2.0 * h21 + h22) - (h00 + 2.0 * h01 + h02),
        (h02 + 2.0 * h12 + h22) - (h00 + 2.0 * h10 + h20)
    );

    // La cara cuyo terreno SUBE hacia la luz es la que la mira. Con la luz a la
    // izquierda (uLx = −1), en el borde izquierdo de una silueta la altura crece
    // hacia la derecha (g.x > 0) y −g·L = +g.x lo ilumina — que es lo que se ve
    // en el mundo real. El 0.5 escala el Sobel (suma de pesos 4) a una rampa
    // que satura justo en los filos duros con la intensidad a 1.
    float shade = -dot(g, vec2(uLx, uLy)) * uStrength * 0.5;

    float a = c.a;
    vec3 rgb = a > 0.0 ? c.rgb / a : vec3(0.0);
    // La cara iluminada funde hacia el color de luz; la opuesta hacia el color
    // de sombra. Con los defaults (blanco y negro) el segundo mix degenera en
    // multiplicar hacia el negro, que oscurece conservando el color.
    vec3 salida = mix(rgb, vec3(uHr, uHg, uHb), clamp(shade, 0.0, 1.0));
    salida = mix(salida, vec3(uSr, uSg, uSb), clamp(-shade, 0.0, 1.0));
    finalColor = vec4(clamp(salida, 0.0, 1.0) * a, a);
}`,
      }),
    apply: (f, v) => {
      const s = f as ShaderFilter
      s.set('uSize', v.size)
      s.set('uStrength', v.strength)
      const rad = (v.angle * Math.PI) / 180
      // Vector HACIA la fuente de luz. La Y va negada porque en pantalla la Y
      // crece hacia abajo y el ángulo se piensa como en una brújula (90° arriba).
      s.set('uLx', Math.cos(rad))
      s.set('uLy', -Math.sin(rad))
      s.set('uInterior', v.interior)
      const luz = unpackRgb(v.light)
      s.set('uHr', luz.r)
      s.set('uHg', luz.g)
      s.set('uHb', luz.b)
      const sombra = unpackRgb(v.shadow)
      s.set('uSr', sombra.r)
      s.set('uSg', sombra.g)
      s.set('uSb', sombra.b)
    },
  },

  {
    type: 'dropShadow',
    label: 'Sombra paralela',
    category: 'Luz y sombra',
    kind: 'filter',
    /**
     * Sombra proyectada sobre la SILUETA de la capa.
     *
     * Como toda sombra, necesita saber dónde acaba la figura, y eso lo dice el
     * canal alfa. Sobre un vídeo opaco no hay silueta que proyectar: el
     * rectángulo entero es la figura y la sombra queda escondida detrás. Para
     * eso se pone un «Quitar blancos» o «Quitar negros» POR DEBAJO (que es lo
     * que se aplica antes), igual que hace el efecto Relleno.
     *
     * La distancia va en píxeles y el ángulo en grados en vez de un desplazamiento
     * en X e Y: mover una sombra se piensa como «de dónde viene la luz», y con
     * dos ejes hay que resolver a mano una trigonometría cada vez que se quiere
     * girar sin cambiar la distancia.
     */
    params: [
      param('distance', 'Distancia', { min: 0, max: 200, step: 1, default: 12 }),
      param('angle', 'Ángulo', { min: 0, max: 360, step: 1, default: 315 }),
      param('size', 'Tamaño', { min: 0, max: 60, step: 0.5, default: 6 }),
      param('opacity', 'Opacidad', { min: 0, max: 100, step: 1, default: 70 }),
      colorParam('color', 'Color', 0x000000),
    ],
    create: () => new DropShadowFilter(),
    apply: (f, v) => {
      const s = f as DropShadowFilter
      // El ángulo se lee como una brújula (0° a la derecha, 90° arriba), así que
      // la Y va negada: en pantalla crece hacia abajo.
      const rad = (v.angle * Math.PI) / 180
      s.offset = { x: Math.cos(rad) * v.distance, y: -Math.sin(rad) * v.distance }
      s.blur = v.size
      s.alpha = v.opacity / 100
      s.color = v.color
    },
  },

  /**
   * Bloom: las luces se desbordan y contagian a lo que tienen alrededor.
   *
   * El «Umbral» es el mando que hay que modular, y no la intensidad: mueve QUÉ
   * partes de la imagen cuentan como luz, así que con el bombo el resplandor
   * brota de los sitios que ya estaban brillando en vez de subir el brillo de
   * todo por igual — que es lo que hace que parezca luz y no una subida de
   * exposición.
   */
  {
    type: 'bloom',
    label: 'Bloom',
    category: 'Luz y sombra',
    kind: 'filter',
    params: [
      param('threshold', 'Umbral', { min: 0, max: 1, step: 0.01, default: 0.5, amount: 60 }),
      param('intensity', 'Intensidad', { min: 0, max: 3, step: 0.01, default: 1, amount: 40 }),
      param('radius', 'Radio', { min: 1, max: 20, step: 0.5, default: 8, amount: 30 }),
    ],
    create: () => new AdvancedBloomFilter(),
    apply: (f, v) => {
      const s = f as AdvancedBloomFilter
      s.threshold = v.threshold
      s.bloomScale = v.intensity
      s.blur = v.radius
    },
  },

  /**
   * Resplandor: un halo alrededor de la SILUETA, no de las luces.
   *
   * Es lo que lo distingue del Bloom, y por eso están los dos: el bloom mira el
   * brillo de cada píxel; esto mira el borde del alfa. Sobre un vídeo opaco no
   * hay silueta que rodear —el rectángulo entero es la figura—, así que va
   * encima de un «Quitar blancos/negros», igual que la Sombra paralela.
   *
   * El «Alcance» NO es un mando: `GlowFilter` lo cuece en el shader y cambiarlo
   * obliga a recompilar el programa, o sea que modularlo recompilaría sesenta
   * veces por segundo. Se fija generoso al crear y lo que se mueve es la fuerza.
   */
  {
    type: 'glow',
    label: 'Resplandor',
    category: 'Luz y sombra',
    kind: 'filter',
    params: [
      param('outer', 'Fuera', { min: 0, max: 10, step: 0.1, default: 3, amount: 70 }),
      param('inner', 'Dentro', { min: 0, max: 10, step: 0.1, default: 0, amount: 30 }),
      colorParam('color', 'Color', 0xffffff),
    ],
    create: () => new GlowFilter({ distance: 20, quality: 0.2 }),
    apply: (f, v) => {
      const s = f as GlowFilter
      s.outerStrength = v.outer
      s.innerStrength = v.inner
      s.color = v.color
    },
  },

  /**
   * Película antigua: grano, arañazos, sepia y viñeta.
   *
   * Dos cosas que lo hacen reproducible, y las dos son reglas del proyecto ya
   * escritas: la semilla sale del id del efecto (`ctx.seed`) y no de
   * `Math.random()`, y el reloj es `songTime` — el mismo de los LFOs—, así que
   * el arañazo cae en el mismo fotograma en la preview y en el export, y
   * exportar dos veces da el mismo fichero. El precio, el de siempre: en pausa
   * el grano se congela.
   */
  {
    type: 'oldFilm',
    label: 'Película antigua',
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('noise', 'Grano', { min: 0, max: 1, step: 0.01, default: 0.3, amount: 40 }),
      param('scratch', 'Arañazos', { min: 0, max: 1, step: 0.01, default: 0.5, amount: 50 }),
      param('sepia', 'Sepia', { min: 0, max: 1, step: 0.01, default: 0.3, amount: 20 }),
      param('vignette', 'Viñeta', { min: 0, max: 1, step: 0.01, default: 0.3, amount: 20 }),
    ],
    create: () => new OldFilmFilter(),
    apply: (f, v, ctx) => {
      const s = f as OldFilmFilter
      s.noise = v.noise
      s.scratch = v.scratch * 2 - 1
      s.sepia = v.sepia
      s.vignetting = v.vignette
      // El arañazo se recoloca con la semilla; avanzarla con el instante de
      // canción es lo que lo hace saltar de fotograma en fotograma.
      s.seed = ctx.seed + ctx.songTime
    },
  },

  /**
   * ASCII: la imagen redibujada con caracteres.
   *
   * Ojo con lo que se le puede pedir: el juego de caracteres es FIJO y se elige
   * por brillo. No deja poner el tuyo — para eso está el encargo de las Bolas
   * con carácter, que es otra cosa y necesita rasterizar un glifo.
   */
  {
    type: 'ascii',
    label: 'ASCII',
    category: 'Textura y señal',
    kind: 'filter',
    params: [
      param('size', 'Tamaño', { min: 2, max: 40, step: 1, default: 10, amount: 50 }),
      colorParam('color', 'Color', 0xffffff),
      // A 0 cada carácter conserva el color del trozo de imagen que sustituye;
      // a 1 se pintan todos del color elegido.
      param('tint', 'Teñir', { min: 0, max: 1, step: 1, default: 0, amount: 0 }),
    ],
    create: () => new AsciiFilter(),
    apply: (f, v) => {
      const s = f as AsciiFilter
      s.size = v.size
      s.color = v.color
      s.replaceColor = v.tint >= 0.5
    },
  },

  /**
   * Desenfoque rápido (Kawase): el mismo aspecto que «Difuminar» por una
   * fracción del coste.
   *
   * No es un capricho de purista. El banco de pruebas de la 2.7 midió el
   * Difuminar en **37 ms por fotograma a 1080×1080** — más del doble del
   * presupuesto entero de un fotograma a 60 fps —, así que una capa con un
   * difuminado ya se come la tasa de refresco. Kawase aproxima el gaussiano con
   * varias pasadas baratas: cuando lo que se quiere es "que esto esté borroso",
   * es el que hay que usar.
   */
  {
    type: 'fastBlur',
    label: 'Desenfoque rápido',
    category: 'Desenfoque',
    kind: 'filter',
    params: [
      param('strength', 'Fuerza', { min: 0, max: 30, step: 0.5, default: 4, amount: 60 }),
    ],
    create: () => new KawaseBlurFilter(),
    apply: (f, v) => {
      ;(f as KawaseBlurFilter).strength = v.strength
    },
  },
  {
    /**
     * Repujado: la imagen como grabada en metal. Es un realce de bordes con luz
     * lateral, así que con la fuerza modulada el relieve «respira» con la
     * música sin cambiar el encuadre.
     */
    type: 'emboss',
    label: 'Repujado',
    category: 'Textura y señal',
    kind: 'filter',
    params: [param('strength', 'Fuerza', { min: 0, max: 20, step: 0.5, default: 5, amount: 60 })],
    create: () => new EmbossFilter(),
    apply: (f, v) => {
      ;(f as EmbossFilter).strength = v.strength
    },
  },
]
