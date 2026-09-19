import {
  Application,
  CanvasTextMetrics,
  Container,
  Sprite,
  Graphics,
  Point,
  Rectangle,
  Text,
  RenderTexture,
  Texture,
  VideoSource,
  type Filter,
  type Ticker,
} from 'pixi.js'
import { audioEngine, energyOf } from './audio'
import { fluxOf } from './bands'
import {
  ancestorsOf,
  findNode as findNodeIn,
  isNumberParam,
  mapNode,
  normalizeStops,
} from '../store/tree'

/**
 * Lee un píxel del lienzo para OBLIGAR a la GPU a terminar lo pendiente.
 *
 * Sin esto, medir el tiempo de dibujar N fotogramas mediría lo que cuesta
 * encolarlos, que es casi nada y no se parece al trabajo real.
 */
async function leerUnPixel(canvas: HTMLCanvasElement): Promise<void> {
  const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
  if (gl) {
    const px = new Uint8Array(4)
    ;(gl as WebGLRenderingContext).readPixels(0, 0, 1, 1, 0x1908, 0x1401, px)
    return
  }
  // Sin acceso al contexto, `toBlob` sirve igual: también espera al render.
  await new Promise<void>((r) => canvas.toBlob(() => r()))
}
import {
  useStore,
  isGroup,
  type AudioModulation,
  type EffectInstance,
  type Layer,
  type LayerNode,
  type LayerTransform,
  type Lfo,
  type VideoClip,
  type Modulation,
  type Shape,
  type Tempo,
  DEFAULT_TEMPO,
} from '../store/useStore'
import { findLfo, lfoSignal } from './lfo'
import { clipRange, isPingPongReturn, pingPongAt, positiveMod, videoTimeAt } from './videoTime'
import { isRandomizable, randomSignal, withRandom } from './randomizer'
import { MAX_PASOS as MAX_DELAY_STEPS } from './delayRing'
import { REVERSE_MAX_SECONDS, buildReverseProxy } from './reverseProxy'
import { VideoDepth, depthTexture, requestDepth } from './depth'
import type { DepthAdjust } from '../store/depthAdjust'
import { applySpans, inSpan, spanSignature } from '../store/nodeSpan'
import { baseAt } from '../store/keyframes'
import { buildTimeMap, mapLookup, shapedCurve } from './timeMap'
import { EFFECT_MAP, seedFromId } from '../effects/registry'
import { SHAPE_MAP } from '../shapes'
import { TEXT_PARAMS, buildTextStyle, textSignature } from '../text'
import { familyStack, fontGeneration } from '../fonts'
import { clampPan, clampZoom, zoomAt as zoomAtPoint, type ViewState } from './viewport'
import { songClock } from './songClock'
import { cameraPermissionGeneration, cameraPool, setCameraStatus, type CameraStatus } from './cameras'
import { listDevices, permissionState } from './mediaDevices'
import { pickDevice } from './devicePick'
import type { CameraState, ParamState } from '../store/tree'
import {
  IDENTITY_ECHO,
  IDENTITY_TIME,
  IDENTITY_TRAIL,
  type EchoDelta,
  type EffectDef,
  type ParamValues,
  type RenderContext,
  type StaticParams,
} from '../effects/types'
import { TRANSFORM_PARAMS } from '../store/transform'
import { spectrogramClient } from './spectrogramClient'
import { MatteFilter } from './customFilters'
import { effectLevels, effectRaw, shapeOwner, signalKey, textOwner } from './levels'
import {
  decayStep,
  envelopeStep,
  isOnset,
  modulate,
  shapeOutput,
  slowAverageStep,
  trailDecay,
} from './shaping'

/**
 * Resolución del mapa de tiempo de los vídeos, en pasos por segundo.
 *
 * A 50 el espectrograma de un tema de 4 minutos son ~12.000 FFTs (un par de
 * segundos, troceados); a 100 sería el doble para ganar una precisión que un
 * envolvente con 20 ms de ataque no tiene. La tabla interpola entre pasos.
 */
const TIME_MAP_RATE = 50

/**
 * Mapa de tiempo de UN nodo con efectos de velocidad.
 *
 * `table` es la integral acumulada de la velocidad (ver `timeMap.ts`). Se
 * conserva la tabla ANTERIOR mientras se calcula la nueva: saltar a la
 * identidad durante el recálculo haría que el vídeo pegara un bandazo cada vez
 * que se toca un deslizador.
 */
interface TimeMapState {
  key: string
  rate: number
  table: Float64Array | null
  promise: Promise<void> | null
}

/**
 * Motor activo. `PixiCanvas` lo publica aquí al arrancar para que el exportador
 * (que no vive en el árbol de React) pueda capturar el lienzo.
 */
export const engineRef: { current: VisualEngine | null } = { current: null }

const engineSubs = new Set<() => void>()

/**
 * Suscribirse a "el motor ya existe" (o dejó de existir).
 *
 * El motor se crea de forma asíncrona, bastante después del primer render, y
 * `engineRef` es un objeto suelto: React no tiene forma de enterarse de que se
 * ha rellenado. Cualquier dato que salga del motor y se pinte en la interfaz
 * —el tope de textura de la tarjeta gráfica, por ejemplo— se quedaba con el
 * valor de reserva del primer render para siempre, enseñando un número
 * inventado con toda la confianza del mundo.
 */
export function subscribeEngine(cb: () => void): () => void {
  engineSubs.add(cb)
  return () => {
    engineSubs.delete(cb)
  }
}

/** Lo llama `PixiCanvas` al publicar o retirar el motor. */
export function notifyEngineChanged() {
  for (const cb of engineSubs) cb()
}

/**
 * Área de filtro de cualquier nodo con efectos: un rectángulo enorme que PixiJS
 * recorta él solo al lienzo (`clipToViewport`).
 *
 * Sin esto, el área del filtro son los bounds del contenido — el RECTÁNGULO de
 * la imagen original — y todo lo que el efecto derrama fuera (un difuminado
 * fuerte sobre una capa sin fondo, un glitch, una separación RGB) se corta a
 * cuchillo justo en ese borde. Enorme a propósito y no "la mesa exacta": el
 * rect se declara en coordenadas locales del nodo, y un grupo encogido o
 * rotado encogería/rotaría con él un rect ajustado.
 */
const FILTER_AREA = new Rectangle(-1e5, -1e5, 2e5, 2e5)

/**
 * Estado de la estela de un nodo.
 *
 * Son DOS texturas que se alternan: en cada fotograma se pinta la acumulada
 * anterior con menos alfa sobre la otra, y encima el contenido actual. No se
 * puede acumular sobre una sola textura porque leerla y escribirla a la vez en
 * la misma pasada no está definido en WebGL.
 */
/**
 * Lo que hace falta para dibujar las copias del eco.
 *
 * `frame` guarda el nodo YA compuesto (con su cadena de efectos aplicada) de
 * este fotograma; las copias son sprites de esa misma textura colocados donde
 * el nodo estaba en cada instante pasado. Es lo que hace que el eco cueste UN
 * render y N sprites en vez de N composiciones enteras del nodo — con la cadena
 * de filtros medida en la 2.7, recomponer ocho veces multiplicaría por ocho un
 * coste que ya no cabe en el presupuesto de un fotograma.
 */
/**
 * Tope de copias. Cada una es una textura del tamaño de la mesa viva a la vez,
 * así que el tope no es de dibujo sino de MEMORIA: a 1080×1080 son ~4,6 MB cada
 * una. Se crean solo las que hagan falta (ver `ensureEcho`), de modo que un eco
 * de tres pasos paga tres, no doce.
 */
const MAX_ECHO_STEPS = 12

/** Una instantánea de la capa: cómo quedó, y en qué instante de la canción. */
interface EchoSlot {
  texture: RenderTexture
  /** Instante de canción en que se tomó. `NaN` = ranura todavía sin llenar. */
  songTime: number
}

/**
 * El eco no recalcula el pasado: lo GUARDA.
 *
 * Cada `spacing` segundos se archiva cómo quedó la capa —ya compuesta, con su
 * cadena de efectos aplicada y con el fotograma de vídeo que estuviera
 * enseñando— y cada copia dibuja la instantánea que le toca. Eso es lo que hace
 * que el eco reproduzca CON RETRASO todo lo que hizo la capa, y no solo por
 * dónde pasó: los efectos modulados por el audio salen en las copias tal como
 * sonaron, sin ningún caso especial, porque nadie los está recalculando.
 *
 * El precio es que esto sí es historia acumulada, con lo que eso implica: tras
 * un salto de la cabeza lectora el eco tarda `pasos · spacing` en rellenarse, y
 * al exportar un fragmento que empieza tarde hay que dibujar en silencio ese
 * mismo rato antes (ver `echoPreRoll`).
 */
/** La copia al revés de un tramo de vídeo (ver `reverseProxy`). */
interface Reverso {
  /** Qué tramo de qué vídeo es: si cambia, la copia ya no vale. */
  clave: string
  /** Para descartar una copia que termina de hacerse cuando ya no hace falta. */
  token: number
  url: string | null
  video: HTMLVideoElement | null
  texture: Texture | null
  listo: boolean
}

interface EchoState {
  slots: EchoSlot[]
  copies: Sprite[]
  /** Lo que se presenta en el árbol: las copias, hermanas de la capa. */
  holder: Container
  width: number
  height: number
  /** Cuándo se archivó la última instantánea. */
  lastCapture: number
  /** Siguiente ranura a escribir (el anillo avanza en círculo). */
  next: number
  /** Con qué separación se llenó: si cambia, lo guardado ya no vale. */
  spacing: number
}

interface TrailState {
  a: RenderTexture // acumulador visible ahora
  b: RenderTexture // el que se está componiendo
  sprite: Sprite // lo que ve el árbol de PixiJS en lugar del contenedor
  fade: Sprite // el acumulador anterior, dibujado con alfa < 1
  holder: Container // envuelve a `fade`: el alfa del nodo raíz no se aplica
  width: number
  height: number
}

/** Objetos de PixiJS que dan vida a un nodo del documento (capa o grupo). */
interface LayerView {
  container: Container
  sprite: Sprite | null
  /**
   * El dibujo de una capa de FORMA. Excluyente con `sprite`: una capa o carga
   * un fichero o se dibuja, nunca las dos cosas.
   */
  graphics: Graphics | null
  /**
   * Firma de lo último que se dibujó en `graphics`.
   *
   * Redibujar una forma es rehacer su geometría y volver a subirla, así que no
   * puede hacerse en cada fotograma «por si acaso»: con los mandos estáticos
   * —que es como nacen— la forma no cambia nunca y el trabajo sería tirarlo
   * entero. Con un mando modulado la firma cambia sola y se redibuja, que es
   * justo cuando hace falta.
   */
  shapeKey: string
  /**
   * El texto rasterizado de una capa escrita. Excluyente con `sprite` y con
   * `graphics`, por el mismo motivo: una capa es de una clase.
   */
  text: Text | null
  /**
   * Firma de lo último que se rasterizó en `text`.
   *
   * Aquí importa más que en las formas. Rasterizar un texto es dibujarlo en un
   * lienzo 2D con la tipografía y subir el resultado a la GPU: cuesta bastante
   * más que rehacer una geometría, y hacerlo «por si acaso» en cada fotograma
   * se notaría en los fps con dos o tres capas de texto en pantalla. La firma la
   * calcula `textSignature`, que además cuantiza los valores para que el temblor
   * de un mando modulado no dispare un re-rasterizado invisible por fotograma.
   */
  textKey: string
  loadedUrl: string | null // qué imagen tiene cargada ahora mismo
  baseScale: number // escala para "contener" la imagen en el formato
  filters: Map<string, { type: string; filter: Filter }>
  chainKey: string // firma de la cadena activa, para no rehacerla cada fotograma
  trail: TrailState | null
  echo: EchoState | null
  /**
   * Salida del nodo a una textura estable. Hace falta cuando el nodo es una
   * máscara o está enmascarado: el filtro de recorte necesita una textura que
   * NO cambie de identidad cada fotograma (la estela alterna entre dos).
   */
  offscreen: RenderTexture | null
  offscreenSize: string
  /** Elemento de vídeo de la capa, si es de vídeo. Lo pilota el reloj del audio. */
  video: HTMLVideoElement | null
  /**
   * La cámara en directo de una capa de cámara.
   *
   * NUNCA en `video`: un `<video>` con una cámara tiene duración infinita, y todo
   * lo que colocan los vídeos (tramo, «Velocidad», export fotograma a fotograma)
   * haría cuentas con ella —posiciones `NaN`, búsquedas imposibles, la cámara
   * pausada al exportar—. Aquí nadie la toca: corre sola.
   */
  liveVideo: HTMLVideoElement | null
  /**
   * Qué tiene abierto la capa de cámara (`deviceId|generación de permiso`), o
   * vacío. Evita reabrir la cámara en cada reconciliado: `syncLayers` también
   * corre al empezar y al terminar un export.
   */
  cameraKey: string
  /** El dispositivo que se pidió al pool, para soltarlo. */
  cameraDevice: string | null
  mirror: boolean
  /**
   * Tramo del vídeo que se repite, copiado del nodo al reconciliar.
   *
   * Se cachea aquí y no se busca el nodo en cada fotograma porque `syncVideos`
   * recorre las VISTAS, no el árbol; es el mismo trato que `loadedUrl`.
   */
  clip: VideoClip | null
  /** Bucle de ida y vuelta, copiado del nodo igual que `clip`. */
  pingPong: boolean
  /** La copia al revés del tramo, para la vuelta del ping-pong (solo vista previa). */
  reverso: Reverso | null
  /**
   * El mapa de profundidad de la foto, pintado cada fotograma en coordenadas de
   * MESA y alineado con ella (ver `updateDepthMaps`). Solo si algún efecto de
   * la capa lo pide.
   */
  depth: { rt: RenderTexture; holder: Container; sprite: Sprite; size: string; listo: boolean } | null
  /**
   * El mapa de un vídeo, que hay que rehacer cada fotograma (`engine/depth.ts`).
   * En las fotos se calcula una vez y vive en la caché del módulo; aquí es de la
   * capa, porque depende del fotograma que se esté viendo.
   */
  depthVideo: VideoDepth | null
  /** Los ajustes del mapa de la capa, copiados del nodo para el contexto. */
  depthAdjust: DepthAdjust | null
  /** La textura del vídeo original, para volver a ella al acabar la vuelta. */
  texturaVideo: Texture | null
  /**
   * Reloj propio del vídeo EN DIRECTO con ida y vuelta, en segundos de vídeo.
   *
   * Con fichero la posición sale del tiempo de canción; en directo no hay
   * posición a la que volver, pero para saber si toca ir o volver hace falta
   * contar cuánto vídeo se ha consumido, a la velocidad de cada fotograma.
   */
  liveClock: number
  /**
   * Velocidad instantánea del vídeo en ESTE fotograma (la publica `animate`).
   *
   * OJO con lo que es y lo que no: la POSICIÓN esperada del vídeo sale siempre
   * del mapa de tiempo, que es lo determinista; esto solo ajusta el
   * `playbackRate` del elemento para que entre corrección y corrección el
   * vídeo corra a la velocidad buena en vez de perseguirla a saltos.
   */
  speedNow: number
  /** Sprite que se muestra en el árbol cuando el nodo va recortado. */
  present: Sprite | null
  matte: MatteFilter | null
  /**
   * La colocación YA MODULADA de este nodo en el último fotograma dibujado.
   *
   * Se guarda porque hay una pregunta que solo se puede contestar mirando lo que
   * de verdad se pintó: cuánto hay que mover un nodo para que siga al ratón. Si
   * el nodo cuelga de un grupo girado o escalado, un píxel de pantalla no es un
   * píxel suyo, y la conversión necesita la rotación y la escala EFECTIVAS de
   * sus padres — que pueden venir del audio y no del documento.
   *
   * Es una foto del fotograma anterior, no del actual, y da igual: a 60 fps la
   * diferencia es menor que el temblor de la mano.
   */
  placed: Record<keyof LayerTransform, number> | null
  /**
   * Qué objeto de PixiJS representa AHORA al nodo: su contenedor, el sprite de
   * la estela o el del recorte. Lo decide `syncLevel` según lo que haya, y lo
   * necesita `animate` para poner ahí la opacidad de este fotograma sin volver
   * a resolver la misma cadena de casos.
   */
  surface: Container | null
}

/**
 * Los mandos que NO son números, tal como los ve un efecto.
 *
 * No se modulan y no cambian de un fotograma a otro, así que aquí no hay
 * ninguna cadena de señal que recorrer: se lee el documento y, si el proyecto
 * no trae el mando, se cae en lo que declare el registro. Un efecto sin mandos
 * de este tipo ni se entera — `apply` puede ignorar el argumento.
 *
 * Es una fachada con métodos, y no el objeto en crudo, para que el efecto no
 * tenga que estrechar tipos ni tratar el caso "no está": pide una rampa y
 * recibe una rampa usable, siempre.
 */
function staticParams(fx: EffectInstance, def: EffectDef): StaticParams {
  const declarado = (key: string) => def.params.find((p) => p.key === key)
  return {
    ramp(key) {
      const state = fx.params[key]
      if (state?.kind === 'ramp') return state.stops
      return normalizeStops(declarado(key)?.defaultStops)
    },
    text(key) {
      const state = fx.params[key]
      if (state?.kind === 'text') return state.value
      return declarado(key)?.defaultText ?? ''
    },
  }
}

/**
 * Motor visual.
 *
 * Dibuja una PILA de capas: cada una con su imagen, su cadena de efectos, su
 * opacidad y su modo de fusión. Cada efecto se modula con su propio rango de
 * ecualizador y su propia sensibilidad al audio.
 *
 * El estado declarativo vive en el store; aquí solo se reconcilia (`syncLayers`)
 * y se anima (`update`, que lee el store cada fotograma para no cachear nada
 * que pueda quedarse viejo).
 */
export class VisualEngine {
  readonly app = new Application()
  private root = new Container()
  private views = new Map<string, LayerView>()
  private placeholder: Graphics | null = null
  private t = 0 // tiempo acumulado (para la animación del placeholder)

  /**
   * Instante de la CANCIÓN que se está dibujando. No es lo mismo que `t`, que
   * es el reloj interno acumulado: `t` corre siempre, y este se queda quieto al
   * pausar, salta al hacer scrub y, en el render offline, es el instante que
   * manda el exportador.
   *
   * Es lo que leen los LFOs, y por eso el vídeo exportado sale idéntico a lo
   * que se veía en pantalla: se dibuja el mismo instante de canción, no el
   * mismo número de fotogramas desde que arrancó nada.
   */
  private songTime = 0
  /** Instante de canción que manda el exportador mientras dura el render. */
  private offlineTime = 0
  /** Pulso y osciladores del documento, releídos en cada fotograma. */
  private tempo: Tempo = DEFAULT_TEMPO()
  /** Para descartar copias al revés que terminan cuando ya no hacen falta. */
  private reversoToken = 0
  /** Qué nodos con tramo estaban dentro al reconciliar por última vez. */
  private spanFirma = ''
  /** Los que ahora mismo están fuera de su tramo (no se ven: el clic no los coge). */
  private fueraDeTramo = new Set<string>()

  /** ¿Está el nodo fuera de su tramo en este instante? */
  isOutOfSpan(id: string): boolean {
    return this.fueraDeTramo.has(id)
  }

  /**
   * El árbol con los tramos aplicados en el instante de canción actual.
   *
   * En directo no se aplican: no hay canción, y el reloj del directo empieza
   * al activarlo, así que un corte en el segundo 30 no significaría nada.
   */
  private conTramos(nodes: LayerNode[]): LayerNode[] {
    return audioEngine.liveActive ? nodes : applySpans(nodes, this.songTime)
  }

  private firmaTramos(nodes: LayerNode[]): string {
    return audioEngine.liveActive ? '' : spanSignature(nodes, this.songTime)
  }
  private lfos: readonly Lfo[] = []
  /** Última generación de fuentes vista, para saber cuándo tirar las métricas. */
  private generacionFuentes = -1
  private fitScale = 1 // escala para "caber" en el hueco
  private viewZoom = 1 // zoom del usuario sobre el ajuste
  /**
   * Desplazamiento de la vista, en píxeles de pantalla, del centro del hueco al
   * centro del lienzo. Como el zoom, es de la pantalla y no del proyecto: ni se
   * guarda ni entra en el historial. Las cuentas viven en `viewport.ts`.
   */
  private viewPanX = 0
  private viewPanY = 0
  /**
   * Calidad de la PREVISUALIZACIÓN (1 = nativa, 0.5 = mitad, 0.25 = un cuarto).
   *
   * Cada filtro es una pasada a pantalla completa, y la previsualización dibuja
   * a la resolución del formato MULTIPLICADA por la densidad de la pantalla: en
   * un 1080p sobre una Retina son 3840×2160 por pasada. Con una cadena de seis
   * efectos eso no se sostiene a 60 fps. Bajar esto solo afecta a lo que ves
   * mientras trabajas — el export usa siempre su propia resolución.
   */
  private previewQuality = 1
  /** Cierto mientras el exportador manda: nadie más debe tocar la resolución. */
  private exporting = false
  // En modo offline manda el exportador: nadie sincroniza vídeos por su cuenta.
  private offline = false
  /**
   * Supermuestreo del export: se dibuja todo a este factor y se reduce al
   * final. Es lo que hace que la previsualización se vea mejor que el fichero
   * — la pantalla Retina ya dibuja al doble y reduce al mostrar.
   */
  private exportScale = 1
  // Envolvente (valor suavizado) de cada efecto, entre fotogramas.
  private envelopes = new Map<string, number>()
  // Vista previa en pausa: si llega un scrub mientras se calcula otro, se
  // apunta el último instante pedido y se atiende al terminar.
  private previewBusy = false
  private previewQueued: number | null = null
  // Solo para el modo golpe: media lenta con la que comparar, e instante del
  // último disparo (para no dispararse cien veces en el mismo bombo).
  private slowAverages = new Map<string, number>()
  private lastOnsets = new Map<string, number>()
  /** Mapa de tiempo por nodo con efectos de velocidad (ver `TimeMapState`). */
  private timeMaps = new Map<string, TimeMapState>()
  /**
   * Espectrograma offline cacheado para los mapas de tiempo.
   *
   * Rehacerlo cuesta segundos; rehacer un mapa desde él, nada. Con la caché,
   * arrastrar un deslizador del efecto recalcula solo la envolvente y la
   * integral, no las doce mil FFTs.
   */
  private specCache: {
    key: string
    promise: Promise<{ rows: Uint8Array[]; sampleRate: number }>
  } | null = null

  async init(host: HTMLDivElement) {
    await this.app.init({
      background: useStore.getState().canvasColor,
      antialias: true,
      resolution: window.devicePixelRatio || 1,
      autoDensity: true,
      // Sin esto, el navegador puede vaciar el buffer tras pintar y el
      // fotograma exportado a PNG/JPEG saldría en negro.
      preserveDrawingBuffer: true,
      // Los filtros propios (umbral, quitar blancos, trazados) están escritos
      // solo en GLSL: forzamos WebGL para que no intente usarlos con WebGPU.
      preference: 'webgl',
    })
    host.appendChild(this.app.canvas)

    // El orden de la pila se aplica por zIndex, no por orden de inserción.
    this.root.sortableChildren = true
    this.app.stage.addChild(this.root)

    this.placeholder = new Graphics()
    this.app.stage.addChild(this.placeholder)

    this.app.ticker.add(this.update)
    this.resize()
  }

  /**
   * Píxeles máximos por lado que admite esta GPU. Pasarse no da un error
   * claro: las texturas salen negras o el contexto se cae.
   */
  get maxTextureSize(): number {
    const gl = (this.app.renderer as unknown as { gl?: WebGL2RenderingContext }).gl
    return gl?.getParameter(gl.MAX_TEXTURE_SIZE) ?? 4096
  }

  /** Cambia el color de la mesa de trabajo (fondo del lienzo). */
  setCanvasColor(color: string) {
    this.app.renderer.background.color = color
  }

  /**
   * Reconcilia la pila de capas con el documento: crea y destruye contenedores,
   * carga las imágenes que hayan cambiado, ajusta opacidad/fusión/orden y
   * rehace las cadenas de filtros que lo necesiten.
   *
   * Se llama en CADA cambio del documento (incluido arrastrar un deslizador),
   * así que todo lo caro está protegido por una comprobación de "¿cambió?".
   */
  syncLayers(nodes: LayerNode[]) {
    // 0. Los tramos en la canción: lo que está fuera del suyo en este instante
    // se reconcilia como oculto (ver `nodeSpan`). Se apunta la huella para que
    // `step` sepa cuándo vuelve a hacer falta.
    this.spanFirma = this.firmaTramos(nodes)
    const conTramos = this.conTramos(nodes)
    this.fueraDeTramo = new Set()
    if (conTramos !== nodes) {
      const walk = (list: LayerNode[]) => {
        for (const n of list) {
          if (n.span && !inSpan(n.span, this.songTime)) this.fueraDeTramo.add(n.id)
          if (isGroup(n)) walk(n.children)
        }
      }
      walk(nodes)
    }
    nodes = conTramos

    // 1. Fuera las vistas de nodos que ya no existen en NINGÚN nivel.
    const live = new Set<string>()
    const collect = (list: LayerNode[]) => {
      for (const node of list) {
        live.add(node.id)
        if (isGroup(node)) collect(node.children)
      }
    }
    collect(nodes)
    const dead = [...this.views].filter(([id]) => !live.has(id))
    if (dead.length > 0) {
      // Antes de destruir nada, soltar del árbol las superficies de las vistas
      // VIVAS: pueden colgar de un contenedor muerto (deshacer un agrupado
      // deja vivo al hijo pero mata al grupo) y `destroy({children: true})`
      // se las llevaría por delante. `syncLevel` las recoloca después.
      for (const [id, view] of this.views) {
        if (!live.has(id)) continue
        view.container.parent?.removeChild(view.container)
        view.present?.parent?.removeChild(view.present)
        view.trail?.sprite.parent?.removeChild(view.trail.sprite)
        view.echo?.holder.parent?.removeChild(view.echo.holder)
      }
      for (const [id, view] of dead) {
        // La cámara primero: con el contenedor se iría el sprite, pero la pista
        // seguiría abierta y la luz de la cámara, encendida.
        this.dropCamera(view)
        this.dropReverso(view)
        this.dropDepth(view)
        this.dropTrail(view)
        this.dropEcho(view)
        this.dropOffscreen(view)
        view.present?.destroy()
        view.matte?.destroy()
        view.graphics?.destroy()
        // Con los hijos se va también la textura de la imagen o el vídeo: si no
        // se pide explícitamente, PixiJS deja la textura viva en la GPU y la
        // capa borrada sigue ocupando memoria hasta recargar la página.
        view.container.destroy({ children: true, texture: true, textureSource: true })
        for (const { filter } of view.filters.values()) filter.destroy()
        this.views.delete(id)
      }
    }

    // 2. Alta o actualización del resto, nivel por nivel.
    this.syncLevel(nodes, this.root)

    // El círculo teaser solo mientras no haya nada montado.
    if (this.placeholder) this.placeholder.visible = nodes.length === 0

    // Soltar envolventes y niveles de lo que ya no existe. Hay dos clases de
    // dueño de señal: un efecto (`fx3`) y la colocación de un nodo (`tr:ly1`).
    const liveOwners = new Set<string>()
    const collectFx = (list: LayerNode[]) => {
      for (const node of list) {
        liveOwners.add(`tr:${node.id}`)
        for (const e of node.effects) liveOwners.add(e.id)
        if (isGroup(node)) collectFx(node.children)
      }
    }
    collectFx(nodes)
    // La clave es `<dueño>:<mando>`, y el dueño puede llevar dos puntos dentro
    // (`tr:ly1:scale`), así que se corta por el ÚLTIMO.
    const stale = (key: string) => !liveOwners.has(key.slice(0, key.lastIndexOf(':')))
    for (const map of [this.envelopes, this.slowAverages, this.lastOnsets, effectLevels, effectRaw]) {
      for (const key of map.keys()) {
        if (stale(key)) map.delete(key)
      }
    }
  }

  /** Reconcilia un nivel del árbol dentro de su contenedor padre. */
  private syncLevel(nodes: LayerNode[], parent: Container) {
    const { format } = useStore.getState()

    nodes.forEach((node, i) => {
      const view = this.views.get(node.id) ?? this.createView(node.id)

      // Una máscara oculta no recorta: se comporta como si no estuviera.
      const masking = !!node.maskMode && node.visible && i + 1 < nodes.length
      const above = i > 0 ? nodes[i - 1] : null
      const maskedBy = above?.maskMode && above.visible ? above : null

      const hasTrail = node.effects.some(
        (e) => e.enabled && EFFECT_MAP[e.type]?.kind === 'trail',
      )
      // Máscara y enmascarado necesitan salida a textura; la estela ya la tiene.
      const needsOffscreen = masking || !!maskedBy
      if (needsOffscreen) this.ensureOffscreen(view, format)
      else this.dropOffscreen(view)

      if (hasTrail) this.ensureTrail(view)
      else this.dropTrail(view)

      // Qué objeto representa al nodo en el árbol de PixiJS.
      let surface: Container
      if (masking) {
        // No se dibuja: solo alimenta el recorte del de abajo.
        this.present(view, parent, null)
        surface = view.container
      } else if (maskedBy) {
        surface = this.ensureMatte(view, parent, maskedBy)
      } else if (hasTrail) {
        surface = view.trail!.sprite
        this.present(view, parent, surface)
      } else {
        surface = view.container
        this.present(view, parent, surface)
      }

      // La opacidad ya NO se fija aquí: es un canal de la colocación y puede
      // reaccionar al audio, así que la pone `animate` en cada fotograma. Aquí
      // solo se apunta DÓNDE hay que ponerla.
      view.surface = surface
      // OJO: nunca `visible = false` para ocultar una máscara. `render()`
      // descarta los contenedores invisibles, así que su textura saldría vacía
      // y no recortaría nada. Para que no se dibuje basta con que esté fuera
      // del árbol, de lo que ya se encarga `present()`.
      surface.visible = node.visible
      surface.blendMode = node.blend
      // El índice 0 del documento se dibuja ARRIBA: en PixiJS, mayor zIndex.
      surface.zIndex = nodes.length - i

      if (view.trail && surface !== view.trail.sprite) {
        // Si la estela no es la superficie, su sprite solo alimenta texturas:
        // debe volcarse limpio, sin la opacidad ni la fusión del nodo.
        view.trail.sprite.alpha = 1
        view.trail.sprite.blendMode = 'normal'
      }

      if (surface !== view.container) {
        // La opacidad y la fusión las lleva la superficie: si se quedaran
        // también en el contenedor se aplicarían dos veces.
        view.container.alpha = 1
        view.container.blendMode = 'normal'
        view.container.visible = true
      }

      if (isGroup(node)) {
        // El pivote en el centro de la mesa hace que escalar o rotar el grupo
        // gire alrededor del centro, no de la esquina superior izquierda.
        view.container.pivot.set(format.width / 2, format.height / 2)
        view.container.sortableChildren = true
        this.syncLevel(node.children, view.container)
      } else {
        view.clip = node.clip
        view.pingPong = node.pingPong
        /*
          Una capa es de UNA clase: fichero, forma o texto. Cambiar de clase
          tiene que soltar lo de la clase anterior — si no, el `Graphics` de una
          forma convertida en texto se quedaría dibujado debajo, vivo y sin que
          nadie lo apunte, y ni el panel ni el árbol dirían nada.
        */
        if (node.mediaType === 'shape') {
          // Una forma no tiene fichero que cargar. Si la capa VENÍA de uno hay
          // que soltarlo igualmente: `loadMedia(null)` destruye sprite, textura
          // y vídeo, que si no se quedarían vivos sin que nadie los apunte.
          if (view.loadedUrl !== null) this.loadMedia(view, null)
          this.dropCamera(view)
          this.dropText(view)
          this.syncShape(view)
        } else if (node.mediaType === 'text') {
          if (view.loadedUrl !== null) this.loadMedia(view, null)
          this.dropCamera(view)
          this.dropShape(view)
          this.syncText(view)
        } else if (node.mediaType === 'camera') {
          if (view.loadedUrl !== null) this.loadMedia(view, null)
          this.dropShape(view)
          this.dropText(view)
          this.syncCamera(view, node.id, node.camera)
        } else {
          this.dropCamera(view)
          this.dropShape(view)
          this.dropText(view)
          if (node.imageUrl !== view.loadedUrl) {
            this.loadMedia(view, node.imageUrl, node.mediaType)
          }
        }
      }

      this.syncFilters(view, node)
    })

    // Mapas de tiempo de los vídeos con efectos de velocidad. Va aquí y no en
    // el bucle de animación: depende solo de la CONFIGURACIÓN (documento), y
    // esto corre una vez por cambio del store, no una por fotograma.
    this.syncTimeMaps(nodes)
  }

  /**
   * Deja EXACTAMENTE `surface` como representante del nodo en `parent` (o
   * ninguno con `null`), sacando del árbol a los otros dos candidatos.
   */
  private present(view: LayerView, parent: Container, surface: Container | null) {
    for (const candidate of [view.container, view.trail?.sprite, view.present]) {
      if (candidate && candidate !== surface && candidate.parent) {
        candidate.parent.removeChild(candidate)
      }
    }
    if (surface && surface.parent !== parent) parent.addChild(surface)
  }

  /** Textura estable a la que se vuelca el nodo cada fotograma. */
  private ensureOffscreen(view: LayerView, format: { width: number; height: number }) {
    // La escala entra en la firma: al cambiarla hay que rehacer la textura.
    const size = `${format.width}x${format.height}@${this.exportScale}`
    if (view.offscreen && view.offscreenSize === size) return
    view.offscreen?.destroy(true)
    view.offscreen = RenderTexture.create({
      width: format.width,
      height: format.height,
      resolution: this.exportScale,
    })
    view.offscreenSize = size
    // La textura cambió de identidad: el filtro que la muestrea ya no vale.
    view.matte?.destroy()
    view.matte = null
  }

  private dropOffscreen(view: LayerView) {
    if (!view.offscreen) return
    view.offscreen.destroy(true)
    view.offscreen = null
    view.offscreenSize = ''
  }

  /** Sprite del contenido recortado por la textura de la máscara de arriba. */
  private ensureMatte(view: LayerView, parent: Container, mask: LayerNode): Container {
    const maskView = this.views.get(mask.id)
    const matteTexture = maskView?.offscreen
    if (!view.offscreen || !matteTexture) {
      // Todavía no hay texturas (primer fotograma): se dibuja sin recortar.
      this.present(view, parent, view.container)
      return view.container
    }

    if (!view.present) view.present = new Sprite()
    view.present.texture = view.offscreen
    if (!view.matte) {
      view.matte = new MatteFilter(
        matteTexture.source,
        mask.maskMode === 'luma',
        mask.maskInvert,
      )
      view.present.filters = [view.matte]
    } else {
      view.matte.luma = mask.maskMode === 'luma'
      view.matte.invert = mask.maskInvert
    }
    this.present(view, parent, view.present)
    return view.present
  }

  private createView(id: string): LayerView {
    const container = new Container()
    this.root.addChild(container)
    const view: LayerView = {
      container,
      sprite: null,
      graphics: null,
      shapeKey: '',
      text: null,
      textKey: '',
      loadedUrl: null,
      baseScale: 1,
      filters: new Map(),
      chainKey: '',
      trail: null,
      echo: null,
      offscreen: null,
      offscreenSize: '',
      video: null,
      liveVideo: null,
      cameraKey: '',
      cameraDevice: null,
      mirror: false,
      clip: null,
      pingPong: false,
      reverso: null,
      texturaVideo: null,
      depth: null,
      depthVideo: null,
      depthAdjust: null,
      liveClock: 0,
      speedNow: 1,
      present: null,
      matte: null,
      surface: null,
      placed: null,
    }
    this.views.set(id, view)
    return view
  }

  /**
   * Prepara la estela de un nodo y devuelve el sprite que lo representa.
   *
   * El contenedor SALE del árbol de PixiJS: a partir de aquí se dibuja a mano
   * dentro de la textura acumuladora, y lo que se ve en su lugar es el sprite.
   */
  private ensureTrail(view: LayerView): Sprite {
    const { format } = useStore.getState()
    if (!view.trail) {
      const make = () =>
        RenderTexture.create({
          width: format.width,
          height: format.height,
          resolution: this.exportScale,
        })
      const fade = new Sprite()
      const holder = new Container()
      holder.addChild(fade)
      const trail: TrailState = {
        a: make(),
        b: make(),
        sprite: new Sprite(),
        fade,
        holder,
        width: format.width,
        height: format.height,
      }
      trail.sprite.texture = trail.a
      view.trail = trail
    }
    return view.trail.sprite
  }

  /** Quita la estela y libera sus texturas. */
  /**
   * Deja listo el anillo del eco para el número de pasos que hagan falta.
   *
   * El anillo CRECE pero no encoge: «Pasos» puede estar modulado por el audio y
   * cambiar varias veces por segundo, y destruir y recrear texturas a ese ritmo
   * sería peor que quedarse con alguna de más. Solo se rehace del todo si cambia
   * el formato de la mesa.
   */
  private ensureEcho(
    view: LayerView,
    format: { width: number; height: number },
    pasos: number,
  ): EchoState {
    const quiere = Math.min(MAX_ECHO_STEPS, Math.max(1, pasos)) + 1
    const state = view.echo
    if (state && state.width === format.width && state.height === format.height) {
      while (state.slots.length < quiere) {
        state.slots.push({
          texture: RenderTexture.create({ width: format.width, height: format.height }),
          songTime: Number.NaN,
        })
      }
      while (state.copies.length < quiere - 1) {
        const s = new Sprite()
        s.visible = false
        state.holder.addChild(s)
        state.copies.push(s)
      }
      return state
    }

    this.dropEcho(view)
    const holder = new Container()
    const slots: EchoSlot[] = []
    const copies: Sprite[] = []
    for (let i = 0; i < quiere; i++) {
      slots.push({
        texture: RenderTexture.create({ width: format.width, height: format.height }),
        songTime: Number.NaN,
      })
    }
    for (let i = 0; i < quiere - 1; i++) {
      const s = new Sprite()
      s.visible = false
      holder.addChild(s)
      copies.push(s)
    }
    view.echo = {
      slots,
      copies,
      holder,
      width: format.width,
      height: format.height,
      lastCapture: Number.NaN,
      next: 0,
      spacing: Number.NaN,
    }
    return view.echo
  }

  private dropEcho(view: LayerView) {
    const e = view.echo
    if (!e) return
    e.holder.parent?.removeChild(e.holder)
    // Los sprites NO son dueños de su textura (la comparten con el anillo), así
    // que se destruyen sin ella y las texturas se sueltan aparte.
    e.holder.destroy({ children: true })
    for (const slot of e.slots) slot.texture.destroy(true)
    view.echo = null
  }

  /** Olvida lo archivado: lo de antes ya no encadena con lo de ahora. */
  private resetEcho(state: EchoState, spacing: number) {
    for (const slot of state.slots) slot.songTime = Number.NaN
    state.lastCapture = Number.NaN
    state.next = 0
    state.spacing = spacing
  }

  /**
   * Archiva la capa si toca, y coloca las copias.
   *
   * Las copias NO se recolocan: la instantánea ya lleva dentro dónde estaba la
   * capa, cómo estaban sus efectos y qué fotograma enseñaba. Se dibujan tal
   * cual, centradas, y lo único que se les aplica es el desvanecido y —si se
   * pide— la escala por paso, que es el único adorno que queda.
   */
  private drawEcho(
    view: LayerView,
    echo: EchoDelta,
    format: { width: number; height: number },
  ) {
    const pasos = Math.max(0, Math.min(MAX_ECHO_STEPS, Math.round(echo.steps)))
    const state = this.ensureEcho(view, format, pasos)
    const ahora = this.songTime
    const spacing = Math.max(0.01, echo.spacing)

    // Lo archivado deja de valer si cambia la separación (las instantáneas
    // estarían a destiempo) o si el reloj ha dado un salto: un scrub, o el
    // arranque de un render offline en mitad del tema.
    const salto =
      !Number.isFinite(state.lastCapture) ||
      ahora < state.lastCapture ||
      ahora - state.lastCapture > spacing * (pasos + 2)
    if (state.spacing !== spacing || salto) this.resetEcho(state, spacing)

    if (!Number.isFinite(state.lastCapture) || ahora - state.lastCapture >= spacing) {
      const slot = state.slots[state.next]
      this.app.renderer.render({ container: view.container, target: slot.texture, clear: true })
      slot.songTime = ahora
      state.next = (state.next + 1) % state.slots.length
      state.lastCapture = ahora
    }

    for (const [i, copia] of state.copies.entries()) {
      const n = i + 1
      if (n > pasos) {
        copia.visible = false
        continue
      }
      // La instantánea de hace `n` pasos: se retrocede por el anillo desde la
      // última escrita. Si todavía no se ha llenado (el eco acaba de empezar o
      // hubo un salto), esa copia simplemente no se dibuja — mejor que enseñar
      // una instantánea de otro momento.
      const idx = (state.next - 1 - n + state.slots.length * 2) % state.slots.length
      const slot = state.slots[idx]
      if (!Number.isFinite(slot.songTime)) {
        copia.visible = false
        continue
      }
      copia.visible = true
      copia.texture = slot.texture
      copia.anchor.set(0.5)
      copia.position.set(format.width / 2, format.height / 2)
      const escala = Math.pow(echo.scale, n)
      copia.scale.set(escala, escala)
      copia.alpha = Math.pow(echo.decay, n)
    }
  }

  /**
   * Cuántos segundos de pasado necesita el eco para estar lleno.
   *
   * El exportador lo usa para dibujar en silencio ese rato ANTES del primer
   * fotograma del rango: sin eso, exportar desde el minuto 2 empezaría con el
   * eco vacío y se iría llenando a la vista, que no es lo que se ve en la
   * previsualización.
   */
  echoPreRoll(): number {
    let max = 0
    const numero = (p: ParamState | undefined) => (p && isNumberParam(p) ? p.base : 0)
    const walk = (nodes: LayerNode[]) => {
      for (const node of nodes) {
        // El retardo escalonado de «Duplicar» también guarda pasado, y puede ir
        // en un grupo: su anillo necesita el mismo rato de relleno que el eco.
        for (const fx of node.effects) {
          if (!fx.enabled || fx.type !== 'duplicate') continue
          const retardo = numero(fx.params.delay)
          if (retardo <= 0.005) continue
          const dir = Math.round(numero(fx.params.delayDir))
          const tramos = Math.round(numero(dir < 2 ? fx.params.columns : fx.params.rows)) - 1
          max = Math.max(max, (Math.min(MAX_DELAY_STEPS, Math.max(0, tramos)) + 1) * retardo)
        }
        if (isGroup(node)) {
          walk(node.children)
          continue
        }
        for (const fx of node.effects) {
          if (!fx.enabled || EFFECT_MAP[fx.type]?.kind !== 'echo') continue
          const pasos = fx.params.steps
          const sep = fx.params.spacing
          const n = pasos && isNumberParam(pasos) ? pasos.base : 0
          const s = sep && isNumberParam(sep) ? sep.base : 0
          max = Math.max(max, Math.min(MAX_ECHO_STEPS, n) * s)
        }
      }
    }
    walk(useStore.getState().layers)
    return max
  }

  private dropTrail(view: LayerView) {
    const t = view.trail
    if (!t) return
    t.sprite.parent?.removeChild(t.sprite)
    t.sprite.destroy()
    t.holder.destroy({ children: true })
    t.a.destroy(true)
    t.b.destroy(true)
    view.trail = null
  }

  /**
   * Un fotograma de estela: se desvanece lo acumulado y se pinta encima lo de
   * ahora.
   *
   * `seconds` es cuánto tarda el rastro en apagarse. Se convierte a un alfa por
   * fotograma con una caída exponencial que TIENE EN CUENTA `dt`: por eso el
   * mismo ajuste dura igual a 24 que a 60 fps. Con un alfa fijo por fotograma,
   * la misma estela duraba el doble al bajar la mitad los fotogramas.
   *
   * El 4 del exponente es a cuántas constantes de tiempo se considera apagado
   * (e⁻⁴ ≈ 2 % de lo que había).
   */
  private drawTrail(
    view: LayerView,
    seconds: number,
    dt: number,
    zoomPerSecond: number,
    spinPerSecond: number,
  ) {
    const t = view.trail
    if (!t) return
    const { format } = useStore.getState()
    const renderer = this.app.renderer
    t.fade.texture = t.a
    t.fade.alpha = trailDecay(seconds, dt)
    // El rastro se repinta transformado: como cada paso parte del acumulado
    // anterior, un zoom pequeñito repetido produce el túnel infinito. Ambos
    // van por segundo, no por fotograma, para no depender de los fps.
    t.fade.anchor.set(0.5)
    t.fade.position.set(format.width / 2, format.height / 2)
    t.fade.scale.set(Math.pow(zoomPerSecond, dt))
    t.fade.rotation = (spinPerSecond * dt * Math.PI) / 180
    renderer.render({ container: t.holder, target: t.b, clear: true })
    renderer.render({ container: view.container, target: t.b, clear: false })

    // Se intercambian: lo recién compuesto pasa a ser lo que se ve.
    const previous = t.a
    t.a = t.b
    t.b = previous
    t.sprite.texture = t.a

  }

  /** Rehace las texturas de estela al cambiar el formato de mesa o la escala. */
  private refreshTrails() {
    const { format } = useStore.getState()
    for (const view of this.views.values()) {
      const t = view.trail
      const igual =
        t && t.width === format.width && t.height === format.height &&
        t.a.source.resolution === this.exportScale
      if (!t || igual) continue
      const make = () =>
        RenderTexture.create({
          width: format.width,
          height: format.height,
          resolution: this.exportScale,
        })
      const viejaA = t.a
      const viejaB = t.b
      t.a = make()
      t.b = make()
      // El acumulado NO se tira: se vuelca reescalado a la textura nueva.
      // Antes se destruía sin más y la estela desaparecía entera justo al
      // exportar (el cambio de resolución rehace las texturas): el PNG o el
      // vídeo arrancaban sin rastro aunque en pantalla se viera.
      const puente = new Sprite(viejaA)
      puente.width = format.width
      puente.height = format.height
      this.app.renderer.render({ container: puente, target: t.a, clear: true })
      puente.destroy()
      viejaA.destroy(true)
      viejaB.destroy(true)
      t.width = format.width
      t.height = format.height
      t.sprite.texture = t.a
    }
    // Las texturas de máscara también son del tamaño de la mesa.
    for (const view of this.views.values()) {
      if (view.offscreen) this.ensureOffscreen(view, format)
    }
  }

  /**
   * Deja lista la superficie de dibujo de una capa de forma.
   *
   * Solo crea el `Graphics`; lo que se pinta dentro lo decide `drawShape` en
   * cada fotograma, porque depende de los valores YA modulados y esos no se
   * conocen al reconciliar.
   */
  private syncShape(view: LayerView) {
    if (view.graphics) return
    const g = new Graphics()
    // Centrado en la mesa, como el sprite de una imagen: la forma se dibuja
    // alrededor de su propio origen y quien la coloca es el bloque
    // «Colocación» del nodo. Si se dibujara en la esquina, escalarla o girarla
    // lo haría alrededor de un punto que no es su centro.
    const { format } = useStore.getState()
    g.position.set(format.width / 2, format.height / 2)
    view.container.addChild(g)
    view.graphics = g
    view.shapeKey = ''
  }

  /**
   * Redibuja la forma de una capa si algo ha cambiado.
   *
   * La firma incluye el formato porque los tamaños van en % del lado corto de
   * la mesa: al cambiar de formato hay que rehacer la geometría aunque los
   * mandos estén exactamente igual.
   */
  private drawShape(view: LayerView, node: Layer, dt: number, frozen: boolean) {
    const g = view.graphics
    const estado = node.shape
    if (!g || !estado) return
    const def = SHAPE_MAP[estado.kind]
    if (!def) return

    const { format } = useStore.getState()
    const values: Record<string, number> = {}
    for (const p of def.params) {
      const state = estado.params[p.key]
      // Igual que en los efectos: un mando que el proyecto no traiga (o que no
      // sea un número) cae a su valor neutro en vez de dejar el hueco.
      if (!state || !isNumberParam(state)) {
        values[p.key] = p.default
        continue
      }
      const signal = this.signalOf(signalKey(shapeOwner(node.id), p.key), state.mod, dt, frozen)
      values[p.key] = modulate(baseAt(state, this.songTime), signal, state.mod.amount, p.min, p.max)
    }

    const key = `${estado.kind}|${format.width}x${format.height}|${def.params
      .map((p) => values[p.key].toFixed(3))
      .join(',')}|${estado.points ? JSON.stringify(estado.points) : ''}`
    if (key === view.shapeKey) return
    view.shapeKey = key

    g.clear()
    def.draw(g, values, { width: format.width, height: format.height, points: estado.points })
  }

  /** Suelta el dibujo de una forma (la capa ha dejado de serlo). */
  private dropShape(view: LayerView) {
    if (!view.graphics) return
    view.graphics.destroy()
    view.graphics = null
    view.shapeKey = ''
  }

  /**
   * Deja la cámara de una capa abierta (o lo que haya que enseñar en su lugar).
   *
   * Idempotente por clave: si ya tiene abierta ESA cámara con ESE permiso, no
   * hace nada más que apuntar el espejo. Cambiar de cámara, o que se conceda
   * permiso (`activateCamera` sube la generación), cambia la clave y reabre.
   */
  private syncCamera(view: LayerView, nodeId: string, cam: CameraState | null) {
    view.mirror = !!cam?.mirror
    if (!cam) {
      this.dropCamera(view)
      return
    }
    const clave = `${cam.deviceId}|${cameraPermissionGeneration()}`
    if (view.cameraKey === clave) return
    this.dropCamera(view)
    view.cameraKey = clave
    void this.openCameraFor(view, nodeId, cam, clave)
  }

  private async openCameraFor(view: LayerView, nodeId: string, cam: CameraState, clave: string) {
    const vigente = () => view.cameraKey === clave && !view.container.destroyed
    setCameraStatus(nodeId, 'connecting')

    /*
      Primero, qué cámara y con qué permiso.

      El id guardado cambia entre ordenadores; el nombre no, así que se busca
      por los dos. Las etiquetas solo llegan con permiso: sin ellas no se puede
      saber si la cámara falta o simplemente no se ve, y tampoco se abre sola —
      el navegador solo pregunta tras un clic, y eso lo pone «Activar».
    */
    const { devices, labelsKnown } = await listDevices('videoinput')
    const permiso = await permissionState('camera')
    if (!vigente()) return
    const { device, match } = pickDevice(cam, devices)
    if (permiso === 'denied') return this.cameraUnavailable(view, nodeId, 'denied')
    if (!labelsKnown && permiso !== 'granted') {
      return this.cameraUnavailable(view, nodeId, 'needs-permission')
    }
    if (!device && match === 'none') return this.cameraUnavailable(view, nodeId, 'missing')
    const deviceId = device?.deviceId ?? cam.deviceId

    let stream: MediaStream
    try {
      stream = await cameraPool.acquire(deviceId)
    } catch (error) {
      if (!vigente()) return
      const nombre = error instanceof Error ? error.name : ''
      return this.cameraUnavailable(
        view,
        nodeId,
        nombre === 'NotAllowedError'
          ? 'denied'
          : nombre === 'NotFoundError' || nombre === 'OverconstrainedError'
            ? 'missing'
            : nombre === 'NotReadableError'
              ? 'in-use'
              : 'error',
      )
    }
    if (!vigente()) {
      cameraPool.release(deviceId)
      return
    }
    view.cameraDevice = deviceId

    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    await new Promise<void>((resolve) => {
      if (video.readyState >= 2) return resolve()
      video.onloadeddata = () => resolve()
      // Una cámara que no manda ningún fotograma no puede dejar esto colgado.
      setTimeout(resolve, 4000)
    })
    await video.play().catch(() => {})
    if (!vigente()) {
      video.srcObject = null
      return
    }

    this.clearCameraSprite(view)
    const sprite = new Sprite(videoTexture(video))
    sprite.anchor.set(0.5)
    view.container.addChild(sprite)
    view.sprite = sprite
    view.liveVideo = video
    // Una cámara puede cambiar de resolución sola (al girar un móvil, o cuando
    // negocia): la textura y el encaje en la mesa tienen que seguirla.
    video.addEventListener('resize', () => {
      if (view.liveVideo !== video || !view.sprite) return
      view.sprite.texture.source.resize(video.videoWidth, video.videoHeight)
      this.layoutView(view)
    })
    // Desenchufada a mitad de sesión.
    for (const pista of stream.getVideoTracks()) {
      pista.addEventListener('ended', () => {
        if (view.liveVideo === video) this.cameraUnavailable(view, nodeId, 'missing')
      })
    }
    this.layoutView(view)
    setCameraStatus(nodeId, 'on')
  }

  /**
   * Enseña en el sitio de la cámara un marcador que explica que no está.
   *
   * Un marcador y no nada: la capa sigue ahí, con su marco de selección, su
   * colocación y sus efectos, y se puede mover mientras se resuelve el permiso.
   * La clave NO se borra, igual que `loadedUrl` al fallar un fichero: si no,
   * cada reconciliado volvería a intentarlo contra el mismo muro.
   */
  private cameraUnavailable(view: LayerView, nodeId: string, status: CameraStatus) {
    if (view.liveVideo) {
      view.liveVideo.pause()
      view.liveVideo.srcObject = null
      view.liveVideo = null
    }
    if (view.cameraDevice) {
      cameraPool.release(view.cameraDevice)
      view.cameraDevice = null
    }
    this.clearCameraSprite(view)
    const sprite = new Sprite(cameraPlaceholder(status))
    sprite.anchor.set(0.5)
    view.container.addChild(sprite)
    view.sprite = sprite
    this.layoutView(view)
    setCameraStatus(nodeId, status)
  }

  private clearCameraSprite(view: LayerView) {
    if (!view.sprite) return
    view.sprite.destroy({ texture: true, textureSource: true })
    view.sprite = null
  }

  /** Suelta la cámara de una capa (se borró, cambió de clase o de cámara). */
  private dropCamera(view: LayerView) {
    // Sin clave no hay cámara: el sprite, si lo hay, es de una imagen o un vídeo.
    if (!view.cameraKey) return
    if (view.liveVideo) {
      view.liveVideo.pause()
      view.liveVideo.srcObject = null
      view.liveVideo = null
    }
    if (view.cameraDevice) {
      cameraPool.release(view.cameraDevice)
      view.cameraDevice = null
    }
    this.clearCameraSprite(view)
    view.cameraKey = ''
  }

  /** Suelta el texto rasterizado (la capa ha dejado de ser de texto). */
  private dropText(view: LayerView) {
    if (!view.text) return
    // Con `destroy()` a secas se tira el objeto pero NO la textura que el
    // rasterizado subió a la GPU, que es lo caro. Es el mismo cuidado que ya se
    // tiene con el sprite de una imagen.
    view.text.destroy({ texture: true, textureSource: true })
    view.text = null
    view.textKey = ''
  }

  /**
   * Deja lista la superficie de una capa de texto.
   *
   * Como con las formas, aquí solo se crea el objeto: lo que dice y con qué
   * pinta lo decide `drawText` en cada fotograma, porque depende de valores ya
   * modulados que al reconciliar todavía no se conocen.
   */
  private syncText(view: LayerView) {
    if (view.text) return
    const t = new Text({ text: '' })
    // Anclado en su centro, igual que el sprite de una imagen: quien lo coloca
    // es el bloque «Colocación» del nodo, y girar o escalar tiene que hacerlo
    // alrededor del centro del texto, no de su esquina.
    t.anchor.set(0.5)
    const { format } = useStore.getState()
    t.position.set(format.width / 2, format.height / 2)
    view.container.addChild(t)
    view.text = t
    view.textKey = ''
  }

  /**
   * Re-rasteriza el texto de una capa si algo ha cambiado.
   *
   * Hermano de `drawShape` y con la misma estructura: se modulan los mandos
   * numéricos, se compone la firma y solo se trabaja si la firma cambió. La
   * diferencia es que aquí entran dos cosas más en juego — el contenido, que es
   * un mando de texto y no se modula, y la fuente, que puede terminar de cargar
   * DESPUÉS del primer dibujo (de ahí la generación en la firma).
   */
  private drawText(view: LayerView, node: Layer, dt: number, frozen: boolean) {
    const t = view.text
    const estado = node.text
    if (!t || !estado) return

    const { format, fonts } = useStore.getState()
    const values: Record<string, number> = {}
    let content = ''
    for (const p of TEXT_PARAMS) {
      const state = estado.params[p.key]
      if (p.control === 'text') {
        content = state?.kind === 'text' ? state.value : (p.defaultText ?? '')
        continue
      }
      // Igual que en los efectos y en las formas: un mando que el proyecto no
      // traiga (o que no sea del tipo esperado) cae a su valor neutro.
      if (!state || !isNumberParam(state)) {
        values[p.key] = p.default
        continue
      }
      const signal = this.signalOf(signalKey(textOwner(node.id), p.key), state.mod, dt, frozen)
      values[p.key] = modulate(baseAt(state, this.songTime), signal, state.mod.amount, p.min, p.max)
    }

    // La fuente puede no estar en la lista (proyecto a medio migrar, o una
    // entrada borrada a mano): se dibuja con la de repuesto en vez de no
    // dibujar nada. Verlo con otra letra es un fallo que se explica solo; no
    // ver el texto parece que la capa está rota.
    const font = fonts.find((f) => f.id === estado.fontId)
    const family = familyStack(font?.id ?? 'none')
    const ctx = { width: format.width, height: format.height }
    const key = textSignature(content, values, family, ctx, fontGeneration())
    if (key === view.textKey) return
    view.textKey = key

    t.text = content
    t.style = buildTextStyle(values, family, ctx)
  }

  /** Carga (o quita) el medio de una capa. Asíncrono: la textura tarda. */
  private async loadMedia(
    view: LayerView,
    url: string | null,
    mediaType: 'image' | 'video' = 'image',
  ) {
    view.loadedUrl = url
    // La copia al revés era de ESTE vídeo; con otro ya no vale. Se suelta antes
    // de destruir el sprite, que podría estar enseñándola.
    this.dropReverso(view)
    view.texturaVideo = null
    if (view.sprite) {
      // Con `destroy()` a secas se tira el sprite pero NO su textura, que se
      // queda ocupando memoria de la GPU sin que nadie la apunte. Cada cambio
      // de imagen dejaba una huérfana; con vídeos 4K eso se nota rápido.
      view.sprite.destroy({ texture: true, textureSource: true })
      view.sprite = null
    }
    if (view.video) {
      view.video.pause()
      view.video.removeAttribute('src')
      view.video = null
    }
    if (!url) return

    let video: HTMLVideoElement | null = null
    let texture: Texture
    try {
      video = mediaType === 'video' ? await loadVideoElement(url) : null
      texture = video ? videoTexture(video) : await loadTextureFromUrl(url)
    } catch (error) {
      // Fichero corrupto o formato que este navegador no decodifica. Sin este
      // `catch` la promesa quedaba rechazada sin que nadie la mirase y la capa
      // salía en blanco sin ninguna explicación.
      console.error('No se pudo cargar el medio de la capa:', url, error)
      // `loadedUrl` se queda apuntando a la url fallida A PROPÓSITO:
      // `syncLayers` corre en cada cambio del documento y volvería a intentarlo
      // sin parar contra un fichero que no va a cargar nunca.
      return
    }

    // Entre la petición y la respuesta la capa pudo cambiar de imagen o morir.
    if (view.loadedUrl !== url || view.container.destroyed) {
      texture.destroy(true)
      return
    }
    const sprite = new Sprite(texture)
    sprite.anchor.set(0.5)
    view.container.addChild(sprite)
    view.sprite = sprite
    view.video = video
    view.texturaVideo = video ? texture : null
    this.layoutView(view)
  }

  /**
   * Se asegura de que haya (o se esté haciendo) la copia al revés del tramo.
   *
   * Espera medio segundo a que el tramo deje de cambiar: arrastrando los
   * corchetes del tramo se rehacería decenas de veces para nada.
   */
  private ensureReverso(view: LayerView, tramo: { start: number; length: number }) {
    const url = view.loadedUrl
    if (!url || tramo.length > REVERSE_MAX_SECONDS) return
    const clave = `${url}|${tramo.start.toFixed(3)}|${tramo.length.toFixed(3)}`
    if (view.reverso?.clave === clave) return
    this.dropReverso(view)
    const token = ++this.reversoToken
    const reverso: Reverso = { clave, token, url: null, video: null, texture: null, listo: false }
    view.reverso = reverso
    const vigente = () => view.reverso?.token === token && !view.container.destroyed
    setTimeout(async () => {
      if (!vigente()) return
      try {
        const hecha = await buildReverseProxy(url, tramo.start, tramo.length, () => !vigente())
        if (!hecha) return
        if (!vigente()) {
          URL.revokeObjectURL(hecha)
          return
        }
        const video = await loadVideoElement(hecha)
        if (!vigente()) {
          video.removeAttribute('src')
          URL.revokeObjectURL(hecha)
          return
        }
        video.loop = false
        reverso.url = hecha
        reverso.video = video
        reverso.texture = videoTexture(video)
        reverso.listo = true
      } catch (error) {
        // Sin copia se sigue buscando a mano, que funciona (a menos fps).
        console.warn('No se pudo preparar la vuelta del ping-pong:', error)
      }
    }, 500)
  }

  /** Suelta la copia al revés, volviendo antes a la textura original si hacía falta. */
  private dropReverso(view: LayerView) {
    const r = view.reverso
    if (!r) return
    this.mostrarVideo(view, 'original')
    r.video?.pause()
    r.video?.removeAttribute('src')
    r.texture?.destroy(true)
    if (r.url) URL.revokeObjectURL(r.url)
    view.reverso = null
  }

  /** Qué enseña el sprite de un vídeo: el original o la copia al revés. */
  private mostrarVideo(view: LayerView, cual: 'original' | 'reverso') {
    const sprite = view.sprite
    const textura = cual === 'reverso' ? view.reverso?.texture : view.texturaVideo
    if (!sprite || !textura || sprite.texture === textura) return
    sprite.texture = textura
    // La copia es más pequeña: recolocar hace que ocupe lo mismo en pantalla.
    this.layoutView(view)
  }

  /**
   * Reconcilia los filtros de PixiJS de UNA capa.
   *
   * LA POSICIÓN DE LA ESTELA PARTE LA CADENA EN DOS. Los filtros que están por
   * ENCIMA de «Estelas» se aplican al fotograma antes de acumularlo; los que
   * están por DEBAJO se aplican al rastro ya acumulado. Son dos cosas muy
   * distintas: difuminar cada fotograma y luego dejar rastro no se parece nada
   * a dejar rastro y luego difuminar el rastro entero.
   *
   * Antes toda la cadena iba al contenedor y la estela se acumulaba siempre al
   * final, así que mover la tarjeta de «Estelas» arriba o abajo no cambiaba
   * nada. Ahora su sitio significa algo.
   */
  private syncFilters(view: LayerView, layer: LayerNode) {
    const ids = new Set(layer.effects.map((e) => e.id))
    for (const [id, entry] of view.filters) {
      if (!ids.has(id)) {
        entry.filter.destroy()
        view.filters.delete(id)
      }
    }
    const { format } = useStore.getState()
    for (const e of layer.effects) {
      const def = EFFECT_MAP[e.type]
      if (def?.kind !== 'filter') continue
      if (!view.filters.has(e.id)) {
        // El efecto se construye a sí mismo. Lo que gira o zooma alrededor de un
        // punto se ancla al centro de la mesa en cada `apply`, no solo aquí:
        // así cambiar de formato no deja el pivote en el centro antiguo.
        view.filters.set(e.id, {
          type: e.type,
          filter: def.create(this.renderContext(e.id, format)),
        })
      }
    }

    // Dónde está «Estelas» en la cadena. Es lo que separa "antes" de "después".
    const trailAt = layer.effects.findIndex((e) => e.enabled && e.type === 'trail')
    // Índice de cada efecto en la lista, para saber si cae por encima o por
    // debajo de la estela sin buscarlo una y otra vez.
    const activos = layer.effects
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => e.enabled && EFFECT_MAP[e.type]?.kind === 'filter')

    // EL PRIMERO DE LA LISTA ES EL ÚLTIMO EN APLICARSE.
    //
    // Es la misma lectura que el panel de capas: lo de arriba va ENCIMA. Un
    // difuminado sobre un pixelado difumina el pixelado, y no al revés. Además
    // los efectos nuevos entran arriba, así que lo que acabas de añadir actúa
    // sobre lo que ya tenías, que es lo que uno espera.
    const debajo = trailAt < 0 ? activos : activos.filter(({ i }) => i > trailAt)
    const encima = trailAt < 0 ? [] : activos.filter(({ i }) => i < trailAt)

    // Rehacer la cadena solo si cambió de verdad (no en cada tirón del slider).
    // El corte entra en la firma: mover «Estelas» sin tocar los filtros también
    // tiene que rehacerla.
    const firma = (l: typeof activos) => l.map(({ e }) => e.id).join(',')
    const chainKey = `${firma(debajo)}|${firma(encima)}`
    if (chainKey === view.chainKey) return
    view.chainKey = chainKey

    // `.reverse()` es lo que traduce "arriba = el último" al orden que espera
    // PixiJS, que aplica `filters[0]` primero.
    const cadena = (l: typeof activos) =>
      l
        .map(({ e }) => view.filters.get(e.id)!.filter)
        .reverse()

    // Lo que está por DEBAJO de la estela se aplica al fotograma antes de
    // acumularlo; lo de por ENCIMA, al rastro ya acumulado.
    view.container.filters = cadena(debajo)
    // Con filtros, el área de trabajo es la mesa entera, no la imagen.
    view.container.filterArea = debajo.length ? FILTER_AREA : undefined

    if (view.trail) {
      view.trail.sprite.filters = cadena(encima)
      view.trail.sprite.filterArea = encima.length ? FILTER_AREA : undefined
    }
  }

  /**
   * Cada efecto calcula su valor con SU ecualizador y SU sensibilidad:
   *   valor = clamp(base + señal_de_su_banda * (amount/100) * recorrido, min, max)
   * donde `recorrido` = max - min. La sensibilidad es un porcentaje de ese
   * recorrido, así que el 100 % significa lo mismo en todos los efectos.
   * Con amount = 0 el efecto queda estático (base puro), sin reaccionar.
   */
  private update = (ticker: Ticker) => this.step(ticker.deltaMS / 1000)

  /**
   * Avanza la animación un intervalo concreto y la deja pintada.
   *
   * Separado del ticker a propósito: en el render offline se llama con un `dt`
   * fijo (1/fps) tantas veces como haga falta, tarde lo que tarde cada
   * fotograma. Así el resultado no depende de la velocidad del ordenador.
   */
  private step(dt: number) {
    this.t += dt
    // Fotograma nuevo: el espectro cacheado deja de valer. A partir de aquí, el
    // primer mando que pida energía le pregunta al analizador y los demás
    // reaprovechan esa lectura.
    audioEngine.beginFrame()
    const { format, layers, isPlaying, tempo, lfos } = useStore.getState()
    this.tempo = tempo
    this.lfos = lfos
    /*
      El tiempo de CANCIÓN, que es lo que leen los LFOs, y si las señales corren.
      La tabla entera está en `songClock`:

      - Con fichero lo dice el reproductor (pausar los para, un scrub los
        recoloca), MENOS la latencia del análisis: el instante que se está
        OYENDO no es la posición del reproductor sino esa menos el retardo de
        salida que iguala sonido e imagen. Sin la resta, los LFOs de la preview
        irían 46 ms por delante de los del vídeo exportado.
      - En el render offline lo dicta el exportador.
      - En directo avanza siempre, desde que se activó la entrada.

      CONGELADO: con el fichero en pausa, las señales se quedan en su último
      valor y las estelas dejan de componerse. Sin esto, al pausar el analizador
      cae a cero, todos los efectos vuelven a su base y el fotograma que ves ya
      no es el que exportarías. Se sigue dibujando cada fotograma: mover un
      deslizador se ve al instante, sobre la imagen congelada.
    */
    const reloj = songClock({
      offline: this.offline,
      offlineTime: this.offlineTime,
      live: audioEngine.liveActive,
      liveElapsed: audioEngine.liveElapsed,
      playing: isPlaying,
      fileTime: audioEngine.currentTime,
      latency: audioEngine.visualLatency,
    })
    this.songTime = reloj.songTime
    // El vídeo también va al instante que se OYE, no a la posición del
    // reproductor: si no, la imagen del vídeo se adelantaría a su sonido.
    // Offline manda el exportador: aquí no se toca ningún vídeo.
    if (reloj.videos === 'file') this.syncVideos(this.songTime, isPlaying)
    else if (reloj.videos === 'live') this.syncVideosLive(dt)
    const frozen = reloj.frozen

    // Una capa acaba de entrar o salir de su tramo: se reconcilia, que es lo
    // que hace el ojo del panel. Solo pasa al cruzar un borde, no cada fotograma.
    if (this.firmaTramos(layers) !== this.spanFirma) this.syncLayers(layers)

    /*
      Una fuente que acaba de cargar obliga a tirar las MÉTRICAS cacheadas.

      PixiJS mide una vez por cadena de familias (`500 83px "ar-x", sans-serif`)
      y se guarda el ascenso y el descenso para siempre. Si esa medida se tomó
      antes de que la fuente estuviera disponible, se quedó con las del
      repuesto — y a partir de ahí el texto se dibuja con la letra BUENA pero
      centrado con las medidas de otra. La diferencia es de un par de píxeles:
      no se ve mirando, se ve al comparar el mismo proyecto recién abierto con
      el que llevaba un rato abierto, y entonces el export no coincide con la
      previsualización.

      La generación ya se recalcula en cada carga (es lo que fuerza el
      re-rasterizado); basta con vaciar la caché en el mismo momento, y antes de
      que ningún texto se rehaga este fotograma.
    */
    const generacion = fontGeneration()
    if (generacion !== this.generacionFuentes) {
      this.generacionFuentes = generacion
      CanvasTextMetrics.clearMetrics()
    }

    this.animate(this.conTramos(layers), dt, format, frozen)
    this.updateDepthMaps()

    if (this.placeholder?.visible) {
      const base = Math.min(format.width, format.height) * 0.18
      const r = base * (1 + Math.sin(this.t * 1.5) * 0.08)
      this.placeholder
        .clear()
        .circle(format.width / 2, format.height / 2, r)
        .fill({ color: 0xe8e2d0 })
        .stroke({ color: 0x8b5cf6, width: 6 })
    }
  }

  /**
   * Coloca los vídeos donde toca según el reloj del audio.
   *
   * La regla: el vídeo se repite tantas veces como haga falta para cubrir el
   * fragmento. Su posición es una FUNCIÓN del tiempo del audio (un módulo), no
   * un reloj aparte — así el vídeo cae siempre igual en cada pasada del bucle,
   * y la vista previa y el vídeo exportado coinciden.
   *
   * En marcha se deja correr solo y solo se corrige si se desvía: forzar
   * `currentTime` en cada fotograma da tirones.
   */
  private syncVideos(time: number, playing: boolean) {
    const { loopEnabled, loopStart, tempo } = useStore.getState()
    const base = loopEnabled ? loopStart : 0
    for (const [id, view] of this.views) {
      const video = view.video
      if (!video?.duration) continue
      // Con un efecto de velocidad, el instante y el origen del bucle pasan por
      // el mapa de tiempo: la posición sigue siendo función del tiempo de
      // canción, solo que medida en "vídeo consumido".
      const { t: mt, b: mb } = this.mappedTimes(id, time, base)
      const esperado = videoTimeAt(mt, mb, view.clip, tempo, video.duration, view.pingPong)
      // El vídeo se deja correr solo, así que el bucle se cierra a mano al
      // llegar al final del TRAMO: sin esto seguiría hasta el final del clip.
      const tramo = clipRange(view.clip, tempo, video.duration)
      // Con ida y vuelta, el `loop` del propio elemento saltaría al principio
      // justo antes de dar la vuelta y se vería un fotograma de A colado en B.
      if (video.loop === view.pingPong) video.loop = !view.pingPong
      if (view.pingPong) this.ensureReverso(view, tramo)
      else if (view.reverso) this.dropReverso(view)
      if (!playing) {
        // En pausa manda el original: el fotograma exacto, como en el export.
        view.reverso?.video?.pause()
        this.mostrarVideo(view, 'original')
        if (!video.paused) video.pause()
        if (Math.abs(video.currentTime - esperado) > 0.05) video.currentTime = esperado
        continue
      }

      /*
        La VUELTA del ping-pong (B→A). Un <video> no se reproduce hacia atrás
        —`playbackRate` no admite negativos—, así que se para y se lleva a mano
        al fotograma que toca. Mientras una búsqueda no ha terminado no se pide
        otra: encadenarlas vacía el decodificador y no llega ninguna.
      */
      if (view.pingPong && isPingPongReturn(mt - mb, tramo.length)) {
        if (!video.paused) video.pause()
        const r = view.reverso
        if (r?.listo && r.video) {
          // Con la copia al revés lista, la vuelta es reproducirla hacia
          // delante, con la misma corrección de deriva que el vídeo normal.
          this.mostrarVideo(view, 'reverso')
          const rv = r.video
          const q = positiveMod(mt - mb, tramo.length * 2) - tramo.length
          if (rv.paused) void rv.play().catch(() => {})
          const desfase = q - rv.currentTime
          if (Math.abs(desfase) > 0.3) {
            rv.currentTime = q
            rv.playbackRate = view.speedNow
          } else {
            rv.playbackRate = Math.max(0.0625, Math.min(16, view.speedNow * (1 + desfase * 1.5)))
          }
          continue
        }
        this.mostrarVideo(view, 'original')
        if (!video.seeking && Math.abs(video.currentTime - esperado) > 1 / 60) {
          video.currentTime = esperado
        }
        continue
      }
      // Ida: el original, y la copia quieta hasta la próxima vuelta.
      if (view.reverso?.video && !view.reverso.video.paused) view.reverso.video.pause()
      this.mostrarVideo(view, 'original')

      if (video.paused) void video.play().catch(() => {})

      // El elemento de vídeo corre solo y no sabe nada del sub-bucle, así que se
      // sale del tramo por su cuenta. En cuanto pasa, se vuelve a meter dentro de
      // un salto: corregirlo con la velocidad tardaría segundos y durante ese
      // rato se estaría viendo material de fuera del tramo elegido.
      const fuera =
        video.currentTime < tramo.start - 0.05 ||
        video.currentTime > tramo.start + tramo.length + 0.05
      if (fuera) {
        video.currentTime = esperado
        video.playbackRate = 1
        continue
      }

      // Diferencia por el camino corto DEL TRAMO: si el tramo dura 2 s, el vídeo
      // va por 1.9 y toca 0.05, faltan 0.15 hacia delante, no sobran 1.85 hacia
      // atrás. Medido sobre la duración del clip entero, esta cuenta daría el
      // camino largo y el vídeo iría frenando sin llegar nunca.
      const desfase = wrapDiff(esperado - video.currentTime, tramo.length)

      if (Math.abs(desfase) > 0.5) {
        // Salto gordo (un scrub, un cambio de bucle): se busca y punto.
        video.currentTime = esperado
        video.playbackRate = view.speedNow
      } else {
        // Desfases pequenos se corrigen ACELERANDO O FRENANDO, no buscando:
        // cada busqueda vacia el decodificador y, si el video va justo, el
        // remedio sale peor que la enfermedad. La velocidad del efecto es la
        // BASE de la corrección: sin ella, un vídeo a ×2 acumularía medio
        // segundo de desfase por segundo y viviría saltando.
        video.playbackRate = Math.max(
          0.0625,
          Math.min(16, view.speedNow * (1 + desfase * 1.5)),
        )
      }
    }
  }

  /**
   * Los vídeos con la entrada en directo: corren solos.
   *
   * Con fichero, la posición de un vídeo es una función del tiempo de canción,
   * para que la preview y el export coincidan fotograma a fotograma. En directo
   * no hay export que igualar ni posición a la que volver, así que corregir la
   * deriva contra un reloj sería dar tirones para nada: el vídeo se deja correr,
   * a la velocidad que diga su efecto «Velocidad» (que puede seguir al sonido en
   * directo), y solo se vuelve a meter en su tramo cuando se sale.
   */
  private syncVideosLive(dt: number) {
    const { tempo } = useStore.getState()
    for (const view of this.views.values()) {
      const video = view.video
      if (!video?.duration) continue
      const tramo = clipRange(view.clip, tempo, video.duration)
      if (video.loop === view.pingPong) video.loop = !view.pingPong
      if (view.pingPong) {
        // Ida y vuelta en directo: el reloj propio cuenta el vídeo consumido y
        // la vuelta se busca a mano, igual que con fichero.
        view.liveClock = positiveMod(view.liveClock + dt * view.speedNow, tramo.length * 2)
        const esperado = tramo.start + pingPongAt(view.liveClock, tramo.length)
        if (isPingPongReturn(view.liveClock, tramo.length)) {
          if (!video.paused) video.pause()
          if (!video.seeking && Math.abs(video.currentTime - esperado) > 1 / 60) {
            video.currentTime = esperado
          }
          continue
        }
        if (Math.abs(video.currentTime - esperado) > 0.25) video.currentTime = esperado
      }
      if (video.paused) void video.play().catch(() => {})
      if (
        video.currentTime < tramo.start - 0.05 ||
        video.currentTime > tramo.start + tramo.length + 0.05
      ) {
        video.currentTime = tramo.start
      }
      const ritmo = Math.max(0.0625, Math.min(16, view.speedNow))
      if (video.playbackRate !== ritmo) video.playbackRate = ritmo
    }
  }

  /** El tiempo de canción del último fotograma (lo miran los tests). */
  get currentSongTime(): number {
    return this.songTime
  }

  /**
   * Coloca los vídeos en un instante EXACTO y espera a que estén ahí.
   *
   * Lo usa el render offline: como no se reproduce nada, hay que buscar el
   * fotograma y esperar al evento `seeked`. El plazo de seguridad evita que un
   * navegador que no lo dispare (por ejemplo si ya estaba en ese punto) deje el
   * export colgado para siempre.
   */
  /**
   * Espera a los mapas de profundidad de las capas de VÍDEO de este fotograma.
   *
   * El export lo llama después de llevar los vídeos a su sitio y antes de
   * dibujar: si no, el fichero llevaría el mapa del fotograma anterior (que es
   * lo que se permite en la vista previa, donde no se nota, pero no aquí).
   */
  async depthFramesReady(): Promise<void> {
    const esperas: Promise<void>[] = []
    for (const view of this.views.values()) {
      if (view.depthVideo && view.video) esperas.push(view.depthVideo.frame(view.video))
    }
    await Promise.all(esperas)
  }

  async seekVideos(time: number): Promise<void> {
    const { loopEnabled, loopStart, tempo } = useStore.getState()
    const base = loopEnabled ? loopStart : 0
    const esperas: Promise<void>[] = []

    for (const [id, view] of this.views) {
      const video = view.video
      if (!video?.duration) continue
      // El export (y el scrub) usan SIEMPRE el original: la copia al revés es
      // de menos resolución y solo existe para que la vista previa vaya fluida.
      view.reverso?.video?.pause()
      this.mostrarVideo(view, 'original')
      const { t: mt, b: mb } = this.mappedTimes(id, time, base)
      const esperado = videoTimeAt(mt, mb, view.clip, tempo, video.duration, view.pingPong)
      if (Math.abs(video.currentTime - esperado) < 0.001) continue
      esperas.push(
        new Promise<void>((resolve) => {
          let hecho = false
          const listo = () => {
            if (hecho) return
            hecho = true
            video.removeEventListener('seeked', listo)
            resolve()
          }
          video.addEventListener('seeked', listo)
          video.currentTime = esperado
          setTimeout(listo, 300)
        }),
      )
    }
    await Promise.all(esperas)

    // Con el vídeo parado hay que pedir la subida del fotograma a la GPU.
    for (const view of this.views.values()) {
      if (view.video) view.sprite?.texture.source.update()
    }
  }

  /**
   * Recoloca el visual en el instante `time` con el audio EN PAUSA.
   *
   * Al arrastrar la cabeza sin sonido no hay nada que analizar en vivo, así
   * que se calcula el espectro de ese instante desde las muestras (la misma
   * FFT del export offline) y se "precalienta" medio segundo de envolventes a
   * 60 pasos por segundo: sin esa historia, ataque, caída y golpe no
   * significarían nada. Así eliges el fotograma exacto mirándolo, no
   * adivinando dónde pausar.
   */
  async previewAt(time: number) {
    // En directo no hay canción entera que analizar, y el espectro impuesto
    // taparía al analizador que está escuchando la entrada.
    if (useStore.getState().isPlaying || this.offline || audioEngine.liveActive) return
    if (this.previewBusy) {
      this.previewQueued = time
      return
    }
    this.previewBusy = true
    try {
      const dt = 1 / 60
      const from = Math.max(0, time - 1.5)
      // En el worker: son 90 FFT por cada arrastre de la cabeza, y antes se
      // pagaban en el hilo principal justo mientras el usuario arrastraba, que
      // es el peor momento posible. La primera llamada decodifica el MP3 entero
      // (segundos); después las muestras ya viven en el worker.
      // `+ dt` para que el último espectro caiga exactamente en `time`.
      const spectra = await spectrogramClient.rows(from, time + dt, 60)
      // La frecuencia con la que el worker calculó estos espectros. Coincide
      // con la del contexto porque `decodeAudioData` remuestrea, pero se pasa
      // explícita para no depender de ello (ver `setFrozenSpectrum`).
      const rate = (await audioEngine.decode()).sampleRate
      const { layers, isPlaying } = useStore.getState()
      // Si mientras decodificaba le han dado al play, manda el análisis vivo.
      if (!isPlaying && !this.offline) {
        // Historia limpia: la envolvente en `time` debe salir del audio previo
        // a ese instante, no de donde estuviera la cabeza antes del salto. Sin
        // esto, saltar de un pasaje fuerte a un silencio dejaba un residuo.
        this.envelopes.clear()
        this.slowAverages.clear()
        this.lastOnsets.clear()
        for (const spectrum of spectra) {
          audioEngine.setFrozenSpectrum(spectrum, rate)
          this.warmSignals(layers, dt)
        }
      }
    } catch {
      // Sin audio cargado no hay nada que previsualizar.
    } finally {
      audioEngine.setFrozenSpectrum(null)
      this.previewBusy = false
    }
    if (this.previewQueued !== null) {
      const queued = this.previewQueued
      this.previewQueued = null
      void this.previewAt(queued)
    }
  }

  /** Avanza un paso las envolventes de TODOS los mandos (para la vista previa). */
  private warmSignals(nodes: LayerNode[], dt: number) {
    for (const node of nodes) {
      // La colocación también reacciona al audio: si no se precalienta, al
      // soltar la cabeza en pausa la capa saltaría a su sitio con un tirón.
      // Solo la señal del SONIDO tiene envolvente que precalentar. La del LFO
      // no lleva estado —se calcula entera desde el tiempo de canción—, así que
      // ya cae en su sitio sin haber pasado por aquí.
      for (const { key } of TRANSFORM_PARAMS) {
        const state = node.transform[key]
        if (state.mod.kind === 'audio' && state.mod.amount !== 0) {
          this.shapedSignal(signalKey(`tr:${node.id}`, key), state.mod, dt)
        }
      }
      for (const fx of node.effects) {
        if (!fx.enabled) continue
        for (const [key, state] of Object.entries(fx.params)) {
          // Los mandos que no son números no se modulan, así que no tienen
          // señal que precalentar.
          if (!isNumberParam(state)) continue
          if (state.mod.kind === 'audio' && state.mod.amount !== 0) {
            this.shapedSignal(signalKey(fx.id, key), state.mod, dt)
          }
        }
      }
      if (isGroup(node)) this.warmSignals(node.children, dt)
    }
  }

  /**
   * Señal de UN mando, venga de donde venga. Es el único sitio donde el motor
   * decide qué mueve un parámetro.
   *
   * Las dos fuentes se comportan de forma muy distinta con la reproducción
   * parada, y las dos son correctas:
   *
   *  - La del SONIDO se congela a mano en su último valor. El analizador solo
   *    oye lo que suena ahora, así que en pausa caería a cero y todo volvería a
   *    su base: el fotograma que ves dejaría de ser el que exportarías.
   *  - La del LFO no necesita congelarse: es una función del tiempo de canción,
   *    que en pausa no avanza. Y como sí cambia al arrastrar la cabeza, hacer
   *    scrub recoloca el movimiento donde le toca, gratis.
   */
  private signalOf(key: string, mod: Modulation, dt: number, frozen: boolean): number {
    if (mod.amount === 0) return 0

    if (mod.kind === 'lfo') {
      const lfo = findLfo(this.lfos, mod.lfoId)
      // Enganchado a un LFO borrado: quieto, y sin romper nada. El ajuste sigue
      // en el documento por si el usuario lo reasigna.
      if (!lfo) return 0
      const signal = lfoSignal(lfo, this.tempo, this.songTime)
      effectLevels.set(key, signal)
      return signal
    }

    return frozen ? (effectLevels.get(key) ?? 0) : this.shapedSignal(key, mod, dt)
  }

  /**
   * Señal moldeada de UN mando: energía de su banda → ganancia → envolvente con
   * ataque/caída → umbral → curva. El resultado (0..1) es lo que multiplica a la
   * sensibilidad, y se publica para el medidor de la tarjeta.
   *
   * `key` identifica al par efecto+parámetro: cada mando lleva su propia
   * envolvente, porque cada uno puede seguir una banda distinta.
   */
  private shapedSignal(key: string, mod: AudioModulation, dtSeconds: number): number {
    const { shape } = mod
    // La ganancia compensa lo flojo o comprimido que venga el tema; satura en 1
    // para que el resto de la cadena siga trabajando en 0..1.
    const raw = Math.min(1, audioEngine.getEnergy(mod.band.low, mod.band.high) * shape.gain)
    effectRaw.set(key, raw)
    const previous = this.envelopes.get(key) ?? 0

    const level =
      shape.mode === 'trigger'
        ? // El modo golpe NO mira la energía sino el flujo espectral: cuánta
          // energía APARECE respecto al instante anterior. La energía a secas
          // confunde un golpe con un pasaje fuerte sostenido.
          this.triggerLevel(
            key,
            shape,
            audioEngine.getFlux(mod.band.low, mod.band.high),
            previous,
            dtSeconds,
          )
        : envelopeStep(raw, previous, shape.attack, shape.release, dtSeconds)
    this.envelopes.set(key, level)

    const signal = shapeOutput(level, shape.mode, shape.threshold, shape.curve)
    effectLevels.set(key, signal)
    return signal
  }

  /**
   * Modo golpe: dispara a 1 cuando la energía SALTA por encima de su propia
   * media reciente, y cae con el tiempo de "caída".
   *
   * Aquí solo vive el ESTADO (media lenta e instante del último disparo); los
   * criterios están en `shaping.ts`, donde se pueden comprobar sin un navegador.
   */
  private triggerLevel(
    key: string,
    shape: Shape,
    flux: number,
    previous: number,
    dt: number,
  ): number {
    const slow = this.slowAverages.get(key) ?? flux
    this.slowAverages.set(key, slowAverageStep(slow, flux, dt))

    const sinceLast = this.t - (this.lastOnsets.get(key) ?? -1)
    if (isOnset(flux, slow, shape.threshold, sinceLast)) {
      this.lastOnsets.set(key, this.t)
      return 1
    }
    return decayStep(previous, shape.release, dt)
  }

  /**
   * Valor ya modulado de CADA mando de un efecto en este fotograma.
   *
   * Cada parámetro tiene su propia banda del ecualizador y su propia respuesta,
   * así que cada uno recorre la cadena entera por separado: energía de su banda
   * → ganancia → envolvente → umbral → curva → valor dentro de su rango.
   */
  private paramValues(
    fx: EffectInstance,
    def: EffectDef,
    dt: number,
    frozen: boolean,
  ): ParamValues {
    const values: Record<string, number> = {}
    for (const p of def.params) {
      const state = fx.params[p.key]
      // Mando que el proyecto guardado no traía: el store lo completa al
      // hidratar, pero un `.arproj` ajeno podría colarse sin él.
      if (!state) {
        values[p.key] = p.default
        continue
      }
      // Rampas y textos no viajan por aquí: llegan al efecto por `StaticParams`.
      // Se rellena igualmente con el valor neutro en vez de dejar el hueco: si
      // la clave faltara, el filtro recibiría `undefined` y lo metería en un
      // uniform sin quejarse — un fallo que no da error y solo se ve en la
      // imagen. Y si lo que hay aquí es un mando NUMÉRICO mal formado (un
      // `.arproj` ajeno, código que construye params a mano sin pasar por la
      // normalización), esto es lo que evita que el efecto se descoloque.
      if (!isNumberParam(state)) {
        values[p.key] = p.default
        continue
      }
      const key = signalKey(fx.id, p.key)
      const signal = this.signalOf(key, state.mod, dt, frozen)
      values[p.key] = modulate(baseAt(state, this.songTime), signal, state.mod.amount, p.min, p.max)
      // El randomizer, encima de lo anterior: sale del tiempo de canción, así
      // que en pausa se queda quieto y al exportar da lo mismo.
      const azar = fx.random
      if (azar && azar.amount !== 0 && isRandomizable(p)) {
        const r = randomSignal(fx.id, p.key, azar, this.tempo, this.songTime)
        values[p.key] = withRandom(values[p.key], r, azar.amount, p.min, p.max)
      }
    }
    return values
  }

  /**
   * Colocación del nodo en este fotograma, con cada canal ya modulado.
   *
   * Misma cadena que la de un mando de efecto — cada canal tiene su banda y su
   * respuesta —, solo que la fuente es la propiedad del nodo y no la lista.
   */
  private transformValues(
    node: LayerNode,
    dt: number,
    frozen: boolean,
  ): Record<keyof LayerTransform, number> {
    const out = {} as Record<keyof LayerTransform, number>
    for (const { key, def } of TRANSFORM_PARAMS) {
      const state = node.transform[key]
      const signalId = signalKey(`tr:${node.id}`, key)
      const signal = this.signalOf(signalId, state.mod, dt, frozen)
      out[key] = modulate(baseAt(state, this.songTime), signal, state.mod.amount, def.min, def.max)
    }
    return out
  }

  /** Lo que necesita saber un filtro sobre el lienzo y su propia semilla. */
  private renderContext(
    effectId: string,
    format: { width: number; height: number },
    view?: LayerView,
  ): RenderContext {
    return {
      width: format.width,
      height: format.height,
      seed: seedFromId(effectId),
      time: this.t,
      songTime: this.songTime,
      depth: view?.depth?.listo ? view.depth.rt.source : null,
      depthAdjust: view?.depthAdjust ?? null,
    }
  }

  /**
   * Prepara (o suelta) el mapa de profundidad de una capa según lo pidan sus
   * efectos.
   *
   * En una FOTO el mapa se calcula una vez y lo guarda el módulo `depth`; en un
   * VÍDEO hace falta uno por fotograma, y de eso se encarga un `VideoDepth` de
   * la propia capa. La cámara en directo se queda fuera de momento: el mapa
   * llegaría siempre tarde y nadie lo ha pedido.
   */
  private ensureDepth(view: LayerView, node: LayerNode, format: { width: number; height: number }) {
    const medio = !isGroup(node) ? node.mediaType : null
    const quiere =
      !isGroup(node) &&
      (medio === 'image' || medio === 'video') &&
      !!view.loadedUrl &&
      node.effects.some((e) => {
        const def = e.enabled ? EFFECT_MAP[e.type] : undefined
        return def?.kind === 'filter' && def.needsDepth === true
      })
    if (!quiere) {
      this.dropDepth(view)
      return
    }
    view.depthAdjust = !isGroup(node) ? node.depth : null
    if (medio === 'image') {
      requestDepth(view.loadedUrl!)
    } else if (!view.depthVideo) {
      view.depthVideo = new VideoDepth(node.id)
    }
    const size = `${format.width}x${format.height}@${this.exportScale}`
    if (view.depth && view.depth.size === size) return
    this.dropDepth(view)
    const sprite = new Sprite()
    sprite.anchor.set(0.5)
    // Dentro de un contenedor: la transformación que se pasa a `render` SUSTITUYE
    // la local del objeto que se pinta, y el sprite perdería la escala que estira
    // el mapa al tamaño de la foto (salía solo en el centro).
    const holder = new Container()
    holder.addChild(sprite)
    view.depth = {
      rt: RenderTexture.create({ width: format.width, height: format.height, resolution: this.exportScale }),
      holder,
      sprite,
      size,
      listo: false,
    }
  }

  private dropDepth(view: LayerView) {
    view.depthAdjust = null
    view.depthVideo?.destroy()
    view.depthVideo = null
    if (!view.depth) return
    view.depth.holder.destroy({ children: true })
    view.depth.rt.destroy(true)
    view.depth = null
  }

  /**
   * Pinta el mapa de profundidad de cada capa que lo usa, alineado con su foto.
   *
   * Va al FINAL del paso, con la transformación global recién calculada de la
   * foto: si se pintara antes, con la de la vuelta anterior, una capa que se
   * mueve llevaría el mapa un fotograma por detrás. Así vale igual en la vista
   * previa que en el export, que también dibuja un paso y luego renderiza.
   */
  private updateDepthMaps() {
    for (const view of this.views.values()) {
      const d = view.depth
      if (!d) continue
      // En un vídeo el mapa se rehace mientras se mira: en la vista previa se
      // pide el del fotograma de ahora y se sigue (llegará en uno o dos), y al
      // exportar ya lo ha esperado `depthFramesReady()` antes de dibujar.
      if (view.depthVideo && !this.offline) {
        // En la vuelta del ping-pong lo que se ve es la copia al revés: el mapa
        // tiene que salir de ESE fotograma, no del original, que está parado.
        const fuente =
          view.reverso?.texture && view.sprite?.texture === view.reverso.texture
            ? view.reverso.video
            : view.video
        if (fuente) view.depthVideo.refresh(fuente)
      }
      const mapa = view.depthVideo
        ? view.depthVideo.texture
        : view.loadedUrl
          ? depthTexture(view.loadedUrl)
          : null
      if (!mapa || !view.sprite) {
        d.listo = false
        continue
      }
      d.sprite.texture = mapa
      // El mapa es más pequeño que la foto: se estira a su tamaño y, con la
      // misma transformación, cae encima píxel a píxel.
      d.sprite.scale.set(view.sprite.texture.width / mapa.width, view.sprite.texture.height / mapa.height)
      this.app.renderer.render({
        container: d.holder,
        target: d.rt,
        clear: true,
        transform: view.sprite.getGlobalTransform(),
      })
      d.listo = true
    }
  }

  /**
   * Aplica los efectos de un nivel del árbol y baja a los hijos.
   *
   * En una capa, las transformaciones mueven su sprite; en un grupo mueven el
   * contenedor entero, así que arrastran a todos sus hijos a la vez (y se
   * multiplican con las de ellos, como debe ser).
   */
  private animate(
    nodes: LayerNode[],
    dt: number,
    format: { width: number; height: number },
    frozen = false,
  ) {
    for (const node of nodes) {
      const view = this.views.get(node.id)
      if (!view || !node.visible) continue

      // La colocación es del NODO, no de la cadena: existe siempre y no depende
      // de que haya efectos.
      const placed = this.transformValues(node, dt, frozen)
      // Se guarda para quien tenga que convertir píxeles de pantalla en
      // movimiento de este nodo (el arrastre en el lienzo). Ver `LayerView`.
      view.placed = placed

      // La opacidad es un canal más de la colocación, así que se aplica aquí y
      // no al reconciliar: puede venir modulada por el audio y cambiar en cada
      // fotograma. Va sobre la superficie que eligió `syncLevel` (el
      // contenedor, el sprite de la estela o el del recorte), que es la misma
      // que lleva la fusión.
      if (view.surface) {
        view.surface.alpha = Math.max(0, Math.min(1, placed.opacity / 100))
      }

      const trail = IDENTITY_TRAIL()
      const echo = IDENTITY_ECHO()
      const timeFlow = IDENTITY_TIME()

      // El mapa de profundidad, si algún efecto de la capa lo lee.
      this.ensureDepth(view, node, format)
      for (const fx of node.effects) {
        if (!fx.enabled) continue
        const def = EFFECT_MAP[fx.type]
        // Tipo que esta build no conoce (proyecto de una versión más nueva):
        // se ignora en silencio, que es mejor que reventar el fotograma.
        if (!def) continue

        const values = this.paramValues(fx, def, dt, frozen)

        // El motor ya no sabe qué es 'trailZoom' ni ningún otro nombre: cada
        // efecto declara lo suyo y aquí solo se le pasa el acumulador.
        if (def.kind === 'trail') {
          def.applyTrail(values, trail)
        } else if (def.kind === 'time') {
          def.applyTime(values, timeFlow)
        } else if (def.kind === 'echo') {
          def.applyEcho(values, echo)
        } else {
          const entry = view.filters.get(fx.id)
          if (entry) {
            def.apply(
              entry.filter,
              values,
              this.renderContext(fx.id, format, view),
              staticParams(fx, def),
            )
          }
        }
      }

      // La forma, si la hay: se redibuja aquí y no al reconciliar porque sus
      // mandos se modulan como cualquier otro y su valor solo se conoce ahora.
      if (!isGroup(node) && node.mediaType === 'shape') {
        this.drawShape(view, node, dt, frozen)
      }

      // Y el texto, por lo mismo: sus mandos se modulan como cualquier otro.
      if (!isGroup(node) && node.mediaType === 'text') {
        this.drawText(view, node, dt, frozen)
      }

      // Se publica la velocidad instantánea, acotada a lo que un elemento de
      // vídeo sabe reproducir. La posición NO sale de aquí sino del mapa de
      // tiempo; esto solo pone el playbackRate en su sitio (ver LayerView).
      view.speedNow = Math.max(1 / 16, Math.min(16, timeFlow.speed))

      const dx = (placed.x / 100) * format.width
      const dy = (placed.y / 100) * format.height
      const radians = (placed.rotation * Math.PI) / 180

      // El estirado por eje multiplica a la escala uniforme: 1 = no tocar.
      const sx = placed.scale * placed.stretchX
      const sy = placed.scale * placed.stretchY

      if (isGroup(node)) {
        // El pivote ya está en el centro de la mesa: hay que devolverlo ahí
        // sumando el desplazamiento, o el grupo saldría descolocado.
        view.container.scale.set(sx, sy)
        view.container.rotation = radians
        view.container.position.set(format.width / 2 + dx, format.height / 2 + dy)
        this.animate(node.children, dt, format, frozen)
      } else {
        /*
          El contenido de la capa: la imagen cargada, la forma dibujada o el
          texto rasterizado. Los tres se colocan igual —son `Container`— y la
          única diferencia es la escala de partida: una imagen se encoge para
          CABER en el formato (`baseScale`), mientras que una forma y un texto
          ya se dibujan en unidades de la mesa y parten de 1.

          Este bloque decía `else if (view.sprite)` cuando llegaron las formas, y
          el resultado fue una forma perfecta clavada en el centro, sin posición,
          ni escala, ni giro, y sin ningún error por ninguna parte. Por eso lo
          que se coloca es «el contenido», no un tipo concreto.
        */
        const contenido = view.sprite ?? view.graphics ?? view.text
        if (contenido) {
          const base = view.sprite ? view.baseScale : 1
          // El espejo de la cámara va AQUÍ: esta línea reescribe la escala en
          // cada fotograma, así que aplicarlo en cualquier otro sitio se perdería
          // al siguiente. Solo con la cámara conectada: el marcador que explica
          // que falta tiene texto y en espejo no se leería.
          const espejo = view.liveVideo && view.mirror ? -1 : 1
          contenido.scale.set(base * sx * espejo, base * sy)
          contenido.rotation = radians
          // La posición se recalcula entera cada fotograma (el centro del
          // formato más el desplazamiento), en vez de acumularse sobre la
          // anterior.
          contenido.position.set(format.width / 2 + dx, format.height / 2 + dy)
        }
      }

      /*
        El eco, DESPUÉS de colocar el contenido y ANTES de la estela.

        El orden importa: la textura tiene que recoger el nodo ya colocado en
        este fotograma, y la estela —si la hay— tiene que acumular el conjunto
        con sus copias, no solo la capa suelta.
      */
      if (!isGroup(node) && echo.steps > 0) {
        this.drawEcho(view, echo, format)
        /*
          El holder de las copias es HERMANO de la capa, nunca hijo suyo.

          Parece un detalle de dónde colgarlo y es la diferencia entre que
          funcione y que no: las copias muestran instantáneas del contenedor de
          la capa, y archivar una nueva mientras el holder cuelga dentro pondría
          como fuente del render la misma textura que se está escribiendo. Es un
          bucle de realimentación, y WebGL lo resuelve devolviendo transparente:
          las copias salían perfectamente colocadas y perfectamente invisibles.
        */
        const state = view.echo!
        const surface = view.surface ?? view.container
        const padre = surface.parent
        if (padre) {
          if (state.holder.parent !== padre) padre.addChild(state.holder)
          /*
            El orden se fija por zIndex, NO por el índice en el padre: la pila de
            capas se ordena así (`surface.zIndex = nodes.length - i`) y el padre
            tiene `sortableChildren`, de modo que colocar el holder por índice no
            servía de nada — se reordenaba solo y acababa con zIndex 0, o sea al
            fondo de TODAS las capas, no detrás de la suya.

            Media unidad arriba o abajo lo deja pegado a su capa sin invadir el
            hueco de la vecina, que está a una unidad entera.
          */
          state.holder.zIndex = surface.zIndex + (echo.inFront ? 0.5 : -0.5)
        }
      } else if (view.echo) {
        this.dropEcho(view)
      }

      // La estela se compone DESPUÉS de mover el contenido: así el rastro
      // recoge la posición de este fotograma, no la del anterior. Y después de
      // bajar a los hijos, para que un grupo acumule a sus hijos ya animados.
      // En pausa NO se compone: el acumulado se queda tal cual (si siguiera
      // desvaneciéndose, la estela desaparecería mientras eliges el fotograma).
      if (trail.seconds !== null && !frozen) {
        this.drawTrail(view, trail.seconds, dt, trail.zoom, trail.spin)
      }

      // Vuelco a la textura estable de quien hace de máscara o va recortado.
      // Va al final para que recoja el estado ya animado de este fotograma.
      if (view.offscreen) {
        const fuente = view.trail ? view.trail.sprite : view.container
        this.app.renderer.render({ container: fuente, target: view.offscreen, clear: true })
      }
    }
  }

  /** Recoloca/reescala la imagen de una capa para "contener" en el formato. */
  private layoutView(view: LayerView) {
    const { format } = useStore.getState()
    if (!view.sprite) return
    const tex = view.sprite.texture
    view.baseScale = Math.min(format.width / tex.width, format.height / tex.height)
    view.sprite.position.set(format.width / 2, format.height / 2)
    view.sprite.scale.set(view.baseScale)
  }

  /** Resolución con la que se dibuja la previsualización. */
  private get previewResolution(): number {
    return (window.devicePixelRatio || 1) * this.previewQuality
  }

  /** Cambia la calidad de la previsualización y repinta. */
  setPreviewQuality(quality: number) {
    if (quality === this.previewQuality) return
    this.previewQuality = quality
    // Durante un export manda el exportador: se aplicará al terminar.
    if (!this.exporting) this.resize()
  }

  /** Ajusta el render a la resolución del formato y escala el canvas en pantalla. */
  resize() {
    const { format } = useStore.getState()
    // Redimensionar durante un export pisaría su resolución y el fichero
    // saldría con el tamaño equivocado.
    this.app.renderer.resize(
      format.width,
      format.height,
      this.exporting ? this.app.renderer.resolution : this.previewResolution,
    )
    // El centro de los filtros que giran o zooman ya no hay que refrescarlo
    // aquí: cada uno lo fija en su `apply`, en cada fotograma.
    for (const view of this.views.values()) this.layoutView(view)
    this.refreshTrails()

    const host = this.app.canvas.parentElement
    if (!host) return
    const pad = 48
    this.fitScale = Math.min(
      (host.clientWidth - pad) / format.width,
      (host.clientHeight - pad) / format.height,
      1,
    )
    this.applyCanvasSize()
  }

  /**
   * Tamaño y sitio del canvas en pantalla: ajuste-para-caber × zoom, desplazado.
   *
   * El desplazamiento es un `translate` de CSS sobre el sitio centrado que ya da
   * el hueco. Todo lo que mide el lienzo con `getBoundingClientRect` —el marco de
   * selección y sus asas— lo recoge solo, sin saber que existe. Se acota aquí,
   * en cada cambio, porque también cambia el tope cuando cambian el hueco
   * (ventana), el formato o el zoom.
   */
  private applyCanvasSize() {
    const { format } = useStore.getState()
    const host = this.app.canvas.parentElement
    if (host) {
      const v = clampPan(this.vista, {
        fit: this.fitScale,
        formatW: format.width,
        formatH: format.height,
        hostW: host.clientWidth,
        hostH: host.clientHeight,
      })
      this.viewPanX = v.panX
      this.viewPanY = v.panY
    }
    const s = this.fitScale * this.viewZoom
    this.app.canvas.style.width = `${format.width * s}px`
    this.app.canvas.style.height = `${format.height * s}px`
    this.app.canvas.style.transform = `translate(${this.viewPanX}px, ${this.viewPanY}px)`
  }

  /**
   * Pasa el lienzo a resolución 1 para que el export salga EXACTAMENTE a los
   * píxeles del formato: con `devicePixelRatio` 2 el lienzo mide el doble
   * (3840×2160 en un 16:9), que MediaRecorder no sostiene en tiempo real.
   */
  private useExportResolution(scale = 1) {
    this.exporting = true
    const { format } = useStore.getState()
    this.exportScale = scale
    this.app.renderer.resize(format.width, format.height, scale)
    // Cambiar la escala invalida las texturas de estela y máscara. No basta con
    // rehacerlas: hay que volver a montar el árbol, porque los sprites y el
    // filtro de recorte siguen apuntando a las viejas (ya destruidas) y el
    // render se queda colgado.
    this.syncLayers(useStore.getState().layers)
    // Las estelas pasan a la resolución del export CONSERVANDO su acumulado.
    this.refreshTrails()
    for (const view of this.views.values()) this.layoutView(view)
    this.applyCanvasSize()
  }

  /** Prepara el lienzo para grabar y devuelve su flujo de vídeo. */
  beginExport(fps: number): MediaStream {
    this.useExportResolution()
    return this.app.canvas.captureStream(fps)
  }

  /**
   * Modo offline: manda el exportador, no el reloj.
   *
   * Se para el ticker para que nadie más dibuje entre fotograma y fotograma, y
   * se pasa a resolución de export. Devuelve el lienzo, que es lo que se
   * codifica.
   */
  beginOffline(scale = 1, startTime = 0): HTMLCanvasElement {
    this.offline = true
    this.offlineTime = startTime
    for (const view of this.views.values()) view.video?.pause()
    this.app.ticker.stop()
    this.useExportResolution(scale)
    return this.app.canvas
  }

  /**
   * Dibuja UN fotograma del render offline, avanzando el reloj interno `dt`.
   *
   * `songTime` es el instante de la canción que corresponde a este fotograma.
   * Dárselo es lo que hace que el vídeo exportado coincida con la vista previa:
   * los LFOs leen ese instante, no cuántos fotogramas lleven dibujados. Sin él
   * se avanza por `dt`, que es lo que quieren los tests visuales.
   */
  renderFrame(dt: number, songTime?: number) {
    this.offlineTime = songTime ?? this.offlineTime + dt
    this.step(dt)
    this.app.renderer.render(this.app.stage)
  }

  /** Cierra el modo offline y devuelve el control al ticker. */
  endOffline() {
    this.offline = false
    this.endExport()
    this.app.ticker.start()
  }

  /**
   * Dibuja unos fotogramas en vacío para que los shaders de los filtros se
   * compilen ANTES de empezar a grabar: esa compilación es justo el tirón que
   * se cuela al principio del vídeo en la grabación en tiempo real.
   */
  /**
   * Cuánto cuesta cada efecto de la cadena del nodo seleccionado, en ms por
   * fotograma.
   *
   * **Se mide apagando, no cronometrando.** Envolver la aplicación de cada
   * filtro con `performance.now()` daría números bonitos y falsos: la GPU
   * trabaja de forma asíncrona, así que el reloj de la CPU solo mide lo que
   * cuesta ENCOLAR el trabajo, no hacerlo. Aquí se dibuja la cadena entera, se
   * vuelve a dibujar sin UN efecto, y la diferencia es lo que costaba ese
   * efecto. Cada tanda termina leyendo un píxel del lienzo, que obliga a la GPU
   * a terminar todo lo pendiente antes de contestar: sin esa lectura se estaría
   * midiendo la cola, no el trabajo.
   *
   * Los efectos se apagan de uno en uno y no acumulativamente porque el coste no
   * es aditivo —una estela cambia lo que cuestan los filtros que van encima—, y
   * lo que el usuario quiere saber es «cuánto me ahorro si quito ESTE».
   */
  async benchmarkChain(frames = 24): Promise<{ id: string; type: string; ms: number }[]> {
    const { selectedLayerId, layers } = useStore.getState()
    const nodo = selectedLayerId ? findNodeIn(layers, selectedLayerId) : null
    if (!nodo || nodo.effects.length === 0) return []

    const activos = nodo.effects.filter((e) => e.enabled)
    const original = nodo.effects

    const medir = async (efectos: EffectInstance[]): Promise<number> => {
      this.aplicarCadenaMedida(nodo.id, efectos)
      // Un par de fotogramas de calentamiento: el primero de una cadena nueva
      // paga la compilación de shaders, que no es parte del coste por fotograma.
      this.warmUp(3)
      const t0 = performance.now()
      for (let i = 0; i < frames; i++) {
        this.step(1 / 60)
        this.app.renderer.render(this.app.stage)
      }
      await leerUnPixel(this.app.canvas as HTMLCanvasElement)
      return (performance.now() - t0) / frames
    }

    try {
      const conTodo = await medir(original)
      const salida: { id: string; type: string; ms: number }[] = []
      for (const fx of activos) {
        const sin = await medir(original.map((e) => (e.id === fx.id ? { ...e, enabled: false } : e)))
        // El suelo en 0 es a propósito: el ruido de medida puede dar diferencias
        // negativas en efectos baratos, y un «−0,03 ms» no significa nada.
        salida.push({ id: fx.id, type: fx.type, ms: Math.max(0, conTodo - sin) })
      }
      return salida.sort((a, b) => b.ms - a.ms)
    } finally {
      this.aplicarCadenaMedida(nodo.id, original)
      this.warmUp(2)
    }
  }

  /** Pone una cadena en el motor SIN tocar el documento (solo para medir). */
  private aplicarCadenaMedida(nodeId: string, efectos: EffectInstance[]) {
    const { layers } = useStore.getState()
    this.syncLayers(mapNode(layers, nodeId, (n) => ({ ...n, effects: efectos }) as LayerNode))
  }

  warmUp(frames = 6) {
    for (let i = 0; i < frames; i++) {
      this.step(1 / 60)
      this.app.renderer.render(this.app.stage)
    }
  }

  /**
   * Captura el fotograma actual a los píxeles exactos del formato. Repinta
   * antes de leer: el ticker podría no haber dibujado aún a la resolución nueva.
   */
  async snapshot(mimeType: string, quality: number, scale = 1): Promise<Blob> {
    const { format } = useStore.getState()
    this.useExportResolution(scale)
    try {
      // Cambiar la escala rehace las texturas de máscara, que salen VACÍAS:
      // hay que dar un paso de animación (con dt 0, que no mueve nada) para
      // que se rellenen antes de leer el lienzo. Las de estela conservan su
      // acumulado (refreshTrails lo vuelca a la textura nueva) y en pausa ese
      // paso ni siquiera las toca: el PNG sale con la estela congelada tal cual.
      this.step(0)
      this.app.renderer.render(this.app.stage)
      const salida = scale > 1 ? downscale(this.app.canvas, format) : this.app.canvas
      return await new Promise<Blob>((resolve, reject) => {
        salida.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('No se pudo leer el lienzo'))),
          mimeType,
          quality,
        )
      })
    } finally {
      this.endExport()
    }
  }

  /** Devuelve el lienzo a la resolución de pantalla al terminar el export. */
  endExport() {
    const { format } = useStore.getState()
    this.exportScale = 1
    this.exporting = false
    this.app.renderer.resize(format.width, format.height, this.previewResolution)
    this.syncLayers(useStore.getState().layers)
    // De vuelta a resolución de pantalla, también sin perder el acumulado.
    this.refreshTrails()
    for (const view of this.views.values()) this.layoutView(view)
    this.applyCanvasSize()
  }

  /**
   * Mantiene al día el mapa de tiempo de cada vídeo con efectos de velocidad.
   *
   * La clave resume TODO lo que cambia la integral: los efectos de tiempo con
   * sus mandos, el pulso, los LFOs REFERENCIADOS (solo esos: tocar un LFO que
   * no se usa aquí no debe rehacer nada), la pista cargada y su duración. Si la
   * clave no cambia, no se hace nada — esto corre en cada cambio del store.
   *
   * Mientras se recalcula se conserva la tabla anterior: saltar a velocidad
   * natural durante el cálculo haría que el vídeo pegara un bandazo con cada
   * toque de deslizador.
   */
  private syncTimeMaps(nodes: LayerNode[]) {
    const { tempo, lfos, duration } = useStore.getState()
    const audioUrl = audioEngine.sourceUrl ?? ''
    const vivos = new Set<string>()

    const walk = (list: LayerNode[]) => {
      for (const node of list) {
        if (isGroup(node)) {
          // Un efecto de velocidad sobre un grupo no hace nada: el grupo no
          // tiene vídeo propio. El panel ya lo avisa.
          walk(node.children)
          continue
        }
        if (node.mediaType !== 'video') continue
        const activos = node.effects.filter(
          (e) => e.enabled && EFFECT_MAP[e.type]?.kind === 'time',
        )
        if (activos.length === 0) continue
        vivos.add(node.id)

        const usados = new Set(
          activos.flatMap((e) =>
            Object.values(e.params)
              .filter((p) => isNumberParam(p) && p.mod.kind === 'lfo')
              .map((p) => (isNumberParam(p) && p.mod.kind === 'lfo' ? p.mod.lfoId : '')),
          ),
        )
        const key = JSON.stringify([
          // Con randomizer, también él y el id del efecto: el id es la semilla
          // del azar, así que dos efectos iguales no dan el mismo mapa.
          activos.map((e) => ({ t: e.type, p: e.params, r: e.random, i: e.random ? e.id : null })),
          tempo,
          lfos.filter((l) => usados.has(l.id)),
          audioUrl,
          Math.round(duration * 100),
          TIME_MAP_RATE,
          // Mismo motivo que en `spectrogramFor`: el mapa se construyó sobre
          // unas filas con una corrección concreta.
          audioEngine.autoGainDb.toFixed(2),
        ])

        const previo = this.timeMaps.get(node.id)
        if (previo?.key === key) continue

        const state: TimeMapState = {
          key,
          rate: TIME_MAP_RATE,
          table: previo?.table ?? null,
          promise: null,
        }
        state.promise = this.computeTimeMap(activos)
          .then((table) => {
            // Si mientras se calculaba llegó una clave más nueva, este
            // resultado ya no describe nada: se tira sin tocar el estado.
            if (this.timeMaps.get(node.id) !== state) return
            state.table = table
            state.promise = null
          })
          .catch((error) => {
            console.error('No se pudo calcular el mapa de tiempo:', error)
            if (this.timeMaps.get(node.id) === state) state.promise = null
          })
        this.timeMaps.set(node.id, state)
      }
    }
    walk(nodes)

    // Fuera los mapas de nodos que ya no los necesitan.
    for (const id of [...this.timeMaps.keys()]) {
      if (!vivos.has(id)) this.timeMaps.delete(id)
    }
  }

  /**
   * Construye la tabla: la integral de la velocidad sobre la canción entera.
   *
   * Cada mando aporta su señal paso a paso — analítica si viene de un LFO,
   * medida sobre el espectrograma si viene del sonido — y en cada paso se
   * evalúa el efecto EXACTAMENTE como lo haría `animate`, con `modulate` y
   * `applyTime`. Es lo que garantiza que la tabla y el directo cuenten la
   * misma historia.
   */
  private async computeTimeMap(efectos: EffectInstance[]): Promise<Float64Array> {
    const { tempo, lfos, duration } = useStore.getState()
    const rate = TIME_MAP_RATE
    // Sin audio no hay reloj que avance, pero el render offline puede pedir
    // cualquier instante: 10 minutos de tabla cubren cualquier uso razonable.
    const seconds = duration > 0 ? duration + 1 : 600
    const steps = Math.max(2, Math.round(seconds * rate))
    const dt = 1 / rate

    // ¿Hace falta el espectrograma? Solo si algún mando cuelga del sonido.
    const necesitaAudio = efectos.some((e) =>
      Object.values(e.params).some(
        (p) => isNumberParam(p) && p.mod.kind === 'audio' && p.mod.amount !== 0,
      ),
    )
    const spec =
      necesitaAudio && audioEngine.sourceUrl
        ? await this.spectrogramFor(audioEngine.sourceUrl, seconds, rate)
        : null

    // La señal de cada mando, precalculada paso a paso.
    const señales = new Map<string, Float32Array | null>()
    for (const fx of efectos) {
      const def = EFFECT_MAP[fx.type]
      if (def?.kind !== 'time') continue
      for (const p of def.params) {
        const state = fx.params[p.key]
        // Un mando que no es un número no tiene señal: no se modula.
        const mod = state && isNumberParam(state) ? state.mod : null
        if (!mod || mod.amount === 0) {
          señales.set(`${fx.id}:${p.key}`, null)
          continue
        }
        if (mod.kind === 'lfo') {
          const lfo = findLfo(lfos, mod.lfoId)
          if (!lfo) {
            señales.set(`${fx.id}:${p.key}`, null)
            continue
          }
          const curva = new Float32Array(steps)
          for (let i = 0; i < steps; i++) curva[i] = lfoSignal(lfo, tempo, i * dt)
          señales.set(`${fx.id}:${p.key}`, curva)
        } else if (spec) {
          // Energía de la banda por paso, con la MISMA cuenta que el
          // analizador en vivo, y después el mismo moldeado.
          const ultimo = spec.rows.length - 1
          const energia = (i: number) =>
            ultimo < 0
              ? 0
              : // La corrección de sonoridad ya viene aplicada en las filas: el
                // worker las calculó con la ventana desplazada.
                energyOf(spec.rows[Math.min(i, ultimo)], spec.sampleRate, mod.band.low, mod.band.high)
          // Y el flujo, que es lo que dispara el modo golpe: la subida respecto
          // a la fila anterior. Sin esto, un mando en modo golpe moviendo la
          // velocidad de un vídeo no dispararía nunca en el export, mientras
          // que en la preview sí — la divergencia que este proyecto no admite.
          const flujo = (i: number) =>
            ultimo < 1 || i < 1
              ? 0
              : fluxOf(
                  spec.rows[Math.min(i, ultimo)],
                  spec.rows[Math.min(i - 1, ultimo)],
                  spec.sampleRate,
                  mod.band.low,
                  mod.band.high,
                )
          señales.set(`${fx.id}:${p.key}`, shapedCurve(energia, mod.shape, steps, dt, flujo))
        } else {
          // Cuelga del sonido pero no hay audio cargado: señal 0, mando quieto.
          señales.set(`${fx.id}:${p.key}`, null)
        }
      }
    }

    // La velocidad en cada paso: cada efecto evaluado como lo haría `animate`.
    const speedAt = (i: number): number => {
      const delta = IDENTITY_TIME()
      for (const fx of efectos) {
        const def = EFFECT_MAP[fx.type]
        if (def?.kind !== 'time') continue
        const values: Record<string, number> = {}
        for (const p of def.params) {
          const state = fx.params[p.key]
          if (!state || !isNumberParam(state)) {
            values[p.key] = p.default
            continue
          }
          const curva = señales.get(`${fx.id}:${p.key}`)
          const señal = curva ? curva[Math.min(i, curva.length - 1)] : 0
          // Con keyframes, la base también se lee en el instante de ESTE paso.
          values[p.key] = modulate(baseAt(state, i * dt), señal, state.mod.amount, p.min, p.max)
          // El randomizer también mueve la «Velocidad»: el mapa tiene que verlo
          // o la posición del vídeo exportado no sería la de la vista previa.
          const azar = fx.random
          if (azar && azar.amount !== 0 && isRandomizable(p)) {
            const r = randomSignal(fx.id, p.key, azar, tempo, i * dt)
            values[p.key] = withRandom(values[p.key], r, azar.amount, p.min, p.max)
          }
        }
        def.applyTime(values, delta)
      }
      return Math.max(1 / 16, Math.min(16, delta.speed))
    }

    return buildTimeMap(speedAt, steps, rate)
  }

  /**
   * Espectrograma offline para los mapas de tiempo, cacheado.
   *
   * Antes esto venía troceado en tandas de 15 s con medio segundo de PRE-ROLL
   * descartado por trozo. Aquello no era un capricho: de una tirada eran
   * segundos de hilo principal congelado justo después de soltar un deslizador,
   * y como el suavizado temporal no viajaba entre llamadas, sin el calentamiento
   * la costura entre trozos aparecía como un bache de energía que no estaba en
   * la música.
   *
   * En el worker no hace falta nada de eso: se pide el rango entero de una vez,
   * el suavizado es continuo de verdad —no una aproximación con pre-roll— y el
   * hilo principal no se entera. El troceo desaparece, y con él sus costuras.
   */
  private spectrogramFor(
    url: string,
    seconds: number,
    rate: number,
  ): Promise<{ rows: Uint8Array[]; sampleRate: number }> {
    // La corrección de sonoridad entra en la clave: las filas se calculan con la
    // ventana de decibelios ya desplazada, así que al apagar el interruptor las
    // guardadas dejan de valer. Sin esto, el ajuste no surtía efecto en la
    // velocidad del vídeo hasta cambiar de pista.
    const key = `${url}|${Math.round(seconds)}|${rate}|${audioEngine.autoGainDb.toFixed(2)}`
    if (this.specCache?.key === key) return this.specCache.promise

    const promise = (async () => {
      // `decode()` está cacheado; hace falta el buffer solo por su frecuencia de
      // muestreo, que es la que convierte bins en hercios. Tiene que ser la del
      // fichero (la misma con la que analizó el worker) y no la del
      // AudioContext, que puede no coincidir.
      const buffer = await audioEngine.decode()
      const rows = await spectrogramClient.rows(0, seconds, rate)
      return { rows, sampleRate: buffer.sampleRate }
    })()

    this.specCache = { key, promise }
    return promise
  }

  /**
   * Espera a que todos los mapas de tiempo estén construidos.
   *
   * Lo llama el exportador ANTES de dibujar el primer fotograma: si no, los
   * primeros saldrían con la tabla vieja (o sin ella) y el resto con la nueva,
   * y el corte quedaría grabado en el fichero.
   */
  async timeMapsReady(): Promise<void> {
    for (let ronda = 0; ronda < 10; ronda++) {
      const pendientes = [...this.timeMaps.values()]
        .map((s) => s.promise)
        .filter((p): p is Promise<void> => p !== null)
      if (pendientes.length === 0) return
      await Promise.all(pendientes)
    }
  }

  /**
   * Tiempo de canción → tiempo "consumido" según el mapa del nodo.
   *
   * Sin mapa (o aún construyéndose por primera vez) devuelve la identidad, que
   * es velocidad natural. Se convierten el instante Y el origen del bucle: el
   * tramo se repite sobre el tiempo consumido, así que ambos extremos tienen
   * que estar en la misma escala.
   */
  private mappedTimes(nodeId: string, time: number, base: number): { t: number; b: number } {
    const st = this.timeMaps.get(nodeId)
    if (!st?.table) return { t: time, b: base }
    return {
      t: mapLookup(st.table, time, st.rate),
      b: mapLookup(st.table, base, st.rate),
    }
  }

  /**
   * Duración del vídeo de una capa, o 0 si todavía no se sabe.
   *
   * La pregunta la hace el panel del tramo. Vive aquí porque el elemento
   * `<video>` es del motor: el documento no guarda la duración —es una propiedad
   * del fichero, no del proyecto— y hasta que el navegador no lee los metadatos
   * no existe.
   */
  videoDuration(nodeId: string): number {
    const d = this.views.get(nodeId)?.video?.duration
    return typeof d === 'number' && Number.isFinite(d) ? d : 0
  }

  /** A qué escala se ve el lienzo en pantalla: lo que cabe × el zoom del usuario. */
  viewScale() {
    return this.fitScale * this.viewZoom
  }

  /**
   * Traduce un gesto del ratón en el movimiento de UN nodo, en % de mesa.
   *
   * Dos conversiones, y ninguna es opcional:
   *
   * 1. **Pantalla → mesa.** El lienzo se enseña escalado por CSS (lo que cabe en
   *    el hueco, por el zoom del pellizco). Sin dividir por esa escala, un
   *    arrastre con el zoom al 200% movería la capa el doble de lo que se ve.
   * 2. **Mesa → espacio del padre.** La posición de un nodo se escribe en las
   *    coordenadas de SU grupo, no en las de la mesa. Si ese grupo está girado
   *    45°, arrastrar en horizontal tiene que repartirse entre su X y su Y o la
   *    capa se va en diagonal. Se deshacen los grupos del más externo al más
   *    interno, que es la inversa exacta del orden en que `animate` los compuso.
   *
   * La rotación y la escala que se deshacen son las YA MODULADAS del último
   * fotograma (`view.placed`), no las del documento: si un grupo está girando
   * con la música, el ratón tiene que seguir al grupo que se ve.
   */
  dragDelta(nodeId: string, dxScreen: number, dyScreen: number): { dx: number; dy: number } {
    const escala = this.viewScale() || 1
    return this.toParentSpace(nodeId, dxScreen / escala, dyScreen / escala)
  }

  /**
   * Lo mismo para un empujón de teclado, que ya viene en % de mesa.
   *
   * Se pasa por la misma inversión y no se escribe directo en el canal porque
   * las flechas se leen en PANTALLA: «izquierda» tiene que llevar la capa a la
   * izquierda de la mesa aunque su grupo esté girado 90°.
   */
  nudgeDelta(nodeId: string, dxPct: number, dyPct: number): { dx: number; dy: number } {
    const { format } = useStore.getState()
    return this.toParentSpace(
      nodeId,
      (dxPct / 100) * format.width,
      (dyPct / 100) * format.height,
    )
  }

  /** De píxeles de mesa a % en el espacio del grupo del que cuelga el nodo. */
  private toParentSpace(nodeId: string, px: number, py: number): { dx: number; dy: number } {
    const { format, layers } = useStore.getState()
    let x = px
    let y = py

    for (const grupo of ancestorsOf(layers, nodeId)) {
      // Sin fotograma dibujado todavía no hay nada que deshacer: se deja pasar
      // el gesto tal cual en vez de descartarlo.
      const p = this.views.get(grupo.id)?.placed
      if (!p) continue
      const rad = (-p.rotation * Math.PI) / 180
      const cos = Math.cos(rad)
      const sin = Math.sin(rad)
      const rx = x * cos - y * sin
      const ry = x * sin + y * cos
      // El estirado por eje multiplica a la escala uniforme, igual que al pintar.
      const sx = p.scale * p.stretchX
      const sy = p.scale * p.stretchY
      // Un grupo aplastado a cero no tiene inversa; se deja el gesto sin escalar
      // en vez de devolver infinito y mandar la capa a ninguna parte.
      x = Math.abs(sx) > 1e-6 ? rx / sx : rx
      y = Math.abs(sy) > 1e-6 ? ry / sy : ry
    }

    return { dx: (x / format.width) * 100, dy: (y / format.height) * 100 }
  }

  /**
   * La caja de cada nodo pedido, en píxeles de PANTALLA relativos al hueco del
   * lienzo, lista para dibujar un marco encima.
   *
   * Son cuatro esquinas y no un rectángulo porque un nodo girado no tiene lados
   * horizontales: devolver `{x,y,ancho,alto}` obligaría a quien dibuja a
   * reconstruir el giro, y el marco de un grupo girado 30° saldría recto.
   *
   * Se mide sobre lo que de verdad se pintó (`worldTransform`), así que la caja
   * recoge la colocación YA MODULADA y también la de todos sus padres. Un nodo
   * cuyo grupo late con el bombo tiene un marco que late con él.
   */
  /**
   * De un punto de la pantalla a las unidades de una FORMA (% del lado corto de
   * la mesa, con su centro en el origen). Es lo que usa la pluma para poner un
   * punto donde se hace clic aunque la capa esté movida, girada o escalada, o
   * dentro de un grupo que lo esté.
   */
  shapePointFromClient(id: string, clientX: number, clientY: number): { x: number; y: number } | null {
    const g = this.views.get(id)?.graphics
    if (!g) return null
    const escala = this.viewScale()
    const caja = (this.app.canvas as HTMLCanvasElement).getBoundingClientRect()
    const local = g.worldTransform.applyInverse(
      new Point((clientX - caja.left) / escala, (clientY - caja.top) / escala),
    )
    const { format } = useStore.getState()
    const u = Math.min(format.width, format.height) / 100
    return { x: local.x / u, y: local.y / u }
  }

  /** Lo contrario: de las unidades de una forma a coordenadas del hueco del lienzo. */
  shapePointToHost(id: string, p: { x: number; y: number }): { x: number; y: number } | null {
    const g = this.views.get(id)?.graphics
    const lienzo = this.app.canvas as HTMLCanvasElement
    const host = lienzo.parentElement
    if (!g || !host) return null
    const escala = this.viewScale()
    const cajaLienzo = lienzo.getBoundingClientRect()
    const cajaHost = host.getBoundingClientRect()
    const { format } = useStore.getState()
    const u = Math.min(format.width, format.height) / 100
    const m = g.worldTransform
    const x = p.x * u
    const y = p.y * u
    return {
      x: (m.a * x + m.c * y + m.tx) * escala + cajaLienzo.left - cajaHost.left,
      y: (m.b * x + m.d * y + m.ty) * escala + cajaLienzo.top - cajaHost.top,
    }
  }

  selectionQuads(ids: readonly string[]): { id: string; points: { x: number; y: number }[] }[] {
    const escala = this.viewScale()
    const lienzo = this.app.canvas as HTMLCanvasElement
    const host = lienzo.parentElement
    if (!host) return []
    // El lienzo va centrado dentro de su hueco: sin este desplazamiento, el
    // marco saldría pegado a la esquina superior izquierda del panel.
    const cajaLienzo = lienzo.getBoundingClientRect()
    const cajaHost = host.getBoundingClientRect()
    const offX = cajaLienzo.left - cajaHost.left
    const offY = cajaLienzo.top - cajaHost.top

    const out: { id: string; points: { x: number; y: number }[] }[] = []
    for (const id of ids) {
      const view = this.views.get(id)
      if (!view) continue
      /*
        Qué objeto mide la caja: en un grupo, su contenedor (que envuelve a los
        hijos); en una capa, su contenido —imagen, forma o texto—, que es quien
        lleva la colocación. Medir el contenedor de una capa daría la caja de la
        mesa entera cuando la capa tiene estela, porque su acumulador ocupa todo.
      */
      const nodo = findNodeIn(useStore.getState().layers, id)
      const obj = nodo && isGroup(nodo) ? view.container : (view.sprite ?? view.graphics ?? view.text)
      if (!obj) continue
      const b = obj.getLocalBounds()
      // Un nodo sin nada dentro (un grupo recién creado y vacío) no tiene caja
      // que enseñar; devolver una de tamaño cero pondría cuatro asas juntas.
      if (!(b.maxX > b.minX) || !(b.maxY > b.minY)) continue
      const m = obj.worldTransform
      const esquinas: [number, number][] = [
        [b.minX, b.minY],
        [b.maxX, b.minY],
        [b.maxX, b.maxY],
        [b.minX, b.maxY],
      ]
      out.push({
        id,
        points: esquinas.map(([x, y]) => ({
          x: (m.a * x + m.c * y + m.tx) * escala + offX,
          y: (m.b * x + m.d * y + m.ty) * escala + offY,
        })),
      })
    }
    return out
  }

  /** La vista, en la forma que usan las cuentas de `viewport.ts`. */
  private get vista(): ViewState {
    return { zoom: this.viewZoom, panX: this.viewPanX, panY: this.viewPanY }
  }

  private aplicarVista(v: ViewState) {
    this.viewZoom = v.zoom
    this.viewPanX = v.panX
    this.viewPanY = v.panY
    this.applyCanvasSize()
  }

  /**
   * Zoom alrededor de un punto de la ventana —el cursor—: lo que hay debajo se
   * queda debajo. Es lo que hacen el pellizco y ⌘ + rueda.
   */
  zoomAt(factor: number, clientX: number, clientY: number) {
    const host = this.app.canvas.parentElement
    if (!host) return this.zoomBy(factor)
    const caja = host.getBoundingClientRect()
    this.aplicarVista(
      zoomAtPoint(this.vista, factor, {
        x: clientX - (caja.left + caja.width / 2),
        y: clientY - (caja.top + caja.height / 2),
      }),
    )
  }

  /** Zoom alrededor del centro del hueco: lo usan los atajos de teclado. */
  zoomBy(factor: number) {
    this.aplicarVista(zoomAtPoint(this.vista, factor, { x: 0, y: 0 }))
  }

  /** Desplaza la vista, en píxeles de pantalla. */
  panBy(dx: number, dy: number) {
    this.aplicarVista({ zoom: this.viewZoom, panX: this.viewPanX + dx, panY: this.viewPanY + dy })
  }

  /** La mesa entera y centrada en el hueco. */
  fitView() {
    this.aplicarVista({ zoom: 1, panX: 0, panY: 0 })
  }

  /** Nombre antiguo de `fitView`; lo siguen usando los scripts del playwright-lab. */
  resetZoom() {
    this.fitView()
  }

  /** Un píxel de mesa por píxel de pantalla, alrededor del centro del hueco. */
  zoomToActualPixels() {
    this.zoomBy(clampZoom(1 / this.fitScale) / this.viewZoom)
  }

  /** El zoom de la vista en %: 100 es un píxel de mesa por píxel de pantalla. */
  zoomPercent() {
    return Math.round(this.viewScale() * 100)
  }

  destroy() {
    // Sin esto la cámara seguiría encendida tras desmontar el lienzo.
    cameraPool.stopAll()
    this.app.destroy(true)
  }
}

/**
 * El marcador que ocupa el sitio de una cámara que no está, con el motivo.
 *
 * 16:9 como una cámara normal, para que la capa ocupe más o menos lo mismo
 * cuando por fin conecte y no haya que recolocarla.
 */
function cameraPlaceholder(status: CameraStatus): Texture {
  const lienzo = document.createElement('canvas')
  lienzo.width = 1280
  lienzo.height = 720
  const ctx = lienzo.getContext('2d')!
  ctx.fillStyle = '#16161f'
  ctx.fillRect(0, 0, 1280, 720)
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'
  ctx.lineWidth = 6
  ctx.setLineDash([24, 18])
  ctx.strokeRect(24, 24, 1232, 672)
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.textAlign = 'center'
  ctx.font = '600 64px sans-serif'
  ctx.fillText('Cámara desconectada', 640, 340)
  ctx.font = '40px sans-serif'
  ctx.fillStyle = 'rgba(255,255,255,0.6)'
  const motivo: Record<CameraStatus, string> = {
    connecting: 'Conectando…',
    on: '',
    'needs-permission': 'Pulsa «Activar» en el panel de la capa',
    denied: 'El permiso de la cámara está bloqueado',
    missing: 'No encuentro esta cámara: elige otra',
    'in-use': 'La está usando otra aplicación',
    error: 'No se ha podido abrir',
  }
  ctx.fillText(motivo[status], 640, 420)
  return Texture.from(lienzo)
}

/**
 * Reduce el lienzo supermuestreado al tamaño final.
 *
 * El navegador interpola al dibujar, que es exactamente el promediado que hace
 * que los bordes salgan finos en vez de dentados.
 */
export function downscale(
  source: HTMLCanvasElement,
  size: { width: number; height: number },
): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = size.width
  out.height = size.height
  const ctx = out.getContext('2d')!
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, size.width, size.height)
  return out
}

/** La misma diferencia, pero medida por el camino corto del bucle. */
function wrapDiff(diff: number, size: number): number {
  const d = positiveMod(diff, size)
  return d > size / 2 ? d - size : d
}

/**
 * Prepara el elemento de vídeo de una capa.
 *
 * Va SIEMPRE mudo: el sonido de la pieza es el MP3 de la barra de transporte, y
 * el audio del vídeo solo estorbaría (y además impediría reproducirlo sin que
 * el usuario interactúe).
 */
function loadVideoElement(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    video.src = url
    video.muted = true
    video.loop = true
    video.playsInline = true
    video.preload = 'auto'
    video.crossOrigin = 'anonymous'
    video.onloadeddata = () => resolve(video)
    video.onerror = () => reject(new Error('No se pudo cargar el vídeo'))
  })
}

/** Textura viva del vídeo. `updateFPS: 0` la refresca en cada render. */
function videoTexture(video: HTMLVideoElement): Texture {
  return new Texture({
    source: new VideoSource({
      resource: video,
      autoPlay: false,
      loop: true,
      muted: true,
      updateFPS: 0,
    }),
  })
}

/** Carga una imagen local como Texture de PixiJS vía el decodificador del navegador. */
function loadTextureFromUrl(url: string): Promise<Texture> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(Texture.from(img))
    img.onerror = () => reject(new Error('No se pudo cargar la imagen'))
    img.src = url
  })
}
