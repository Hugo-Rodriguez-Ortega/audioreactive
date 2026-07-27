import {
  Application,
  Container,
  Sprite,
  Graphics,
  RenderTexture,
  Texture,
  VideoSource,
  type Filter,
  type Ticker,
} from 'pixi.js'
import { audioEngine } from './audio'
import { useStore, isGroup, type EffectInstance, type LayerNode } from '../store/useStore'
import { EFFECT_MAP } from '../effects/meta'
import { createFilter, applyParam } from './effects'
import { MatteFilter } from './customFilters'
import { effectLevels, effectRaw } from './levels'

/**
 * Motor activo. `PixiCanvas` lo publica aquí al arrancar para que el exportador
 * (que no vive en el árbol de React) pueda capturar el lienzo.
 */
export const engineRef: { current: VisualEngine | null } = { current: null }

/**
 * Estado de la estela de un nodo.
 *
 * Son DOS texturas que se alternan: en cada fotograma se pinta la acumulada
 * anterior con menos alfa sobre la otra, y encima el contenido actual. No se
 * puede acumular sobre una sola textura porque leerla y escribirla a la vez en
 * la misma pasada no está definido en WebGL.
 */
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
  loadedUrl: string | null // qué imagen tiene cargada ahora mismo
  baseScale: number // escala para "contener" la imagen en el formato
  filters: Map<string, { type: string; filter: Filter }>
  chainKey: string // firma de la cadena activa, para no rehacerla cada fotograma
  trail: TrailState | null
  /**
   * Salida del nodo a una textura estable. Hace falta cuando el nodo es una
   * máscara o está enmascarado: el filtro de recorte necesita una textura que
   * NO cambie de identidad cada fotograma (la estela alterna entre dos).
   */
  offscreen: RenderTexture | null
  offscreenSize: string
  /** Elemento de vídeo de la capa, si es de vídeo. Lo pilota el reloj del audio. */
  video: HTMLVideoElement | null
  /** Sprite que se muestra en el árbol cuando el nodo va recortado. */
  present: Sprite | null
  matte: MatteFilter | null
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
  private fitScale = 1 // escala para "caber" en el hueco
  private viewZoom = 1 // zoom del usuario (pellizco) sobre el ajuste
  private exportPrevResolution = 1 // resolución de pantalla, guardada al exportar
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
  // Solo para el modo golpe: media lenta con la que comparar, e instante del
  // último disparo (para no dispararse cien veces en el mismo bombo).
  private slowAverages = new Map<string, number>()
  private lastOnsets = new Map<string, number>()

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
    // 1. Fuera las vistas de nodos que ya no existen en NINGÚN nivel.
    const live = new Set<string>()
    const collect = (list: LayerNode[]) => {
      for (const node of list) {
        live.add(node.id)
        if (isGroup(node)) collect(node.children)
      }
    }
    collect(nodes)
    for (const [id, view] of this.views) {
      if (!live.has(id)) {
        this.dropTrail(view)
        this.dropOffscreen(view)
        view.present?.destroy()
        view.matte?.destroy()
        view.container.destroy({ children: true })
        for (const { filter } of view.filters.values()) filter.destroy()
        this.views.delete(id)
      }
    }

    // 2. Alta o actualización del resto, nivel por nivel.
    this.syncLevel(nodes, this.root)

    // El círculo teaser solo mientras no haya nada montado.
    if (this.placeholder) this.placeholder.visible = nodes.length === 0

    // Soltar envolventes y niveles de efectos que ya no existen.
    const liveEffects = new Set<string>()
    const collectFx = (list: LayerNode[]) => {
      for (const node of list) {
        for (const e of node.effects) liveEffects.add(e.id)
        if (isGroup(node)) collectFx(node.children)
      }
    }
    collectFx(nodes)
    for (const id of this.envelopes.keys()) {
      if (!liveEffects.has(id)) {
        this.envelopes.delete(id)
        this.slowAverages.delete(id)
        this.lastOnsets.delete(id)
        effectLevels.delete(id)
        effectRaw.delete(id)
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

      surface.alpha = node.opacity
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
      } else if (node.imageUrl !== view.loadedUrl) {
        this.loadMedia(view, node.imageUrl, node.mediaType)
      }

      this.syncFilters(view, node)
    })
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
      loadedUrl: null,
      baseScale: 1,
      filters: new Map(),
      chainKey: '',
      trail: null,
      offscreen: null,
      offscreenSize: '',
      video: null,
      present: null,
      matte: null,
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
    const decay = seconds > 0 ? Math.exp((-4 * dt) / seconds) : 0

    t.fade.texture = t.a
    t.fade.alpha = decay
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

  /** Rehace las texturas de estela cuando cambia el formato de la mesa. */
  private refreshTrails() {
    const { format } = useStore.getState()
    for (const view of this.views.values()) {
      const t = view.trail
      const igual =
        t && t.width === format.width && t.height === format.height &&
        t.a.source.resolution === this.exportScale
      if (!t || igual) continue
      t.a.destroy(true)
      t.b.destroy(true)
      const make = () =>
        RenderTexture.create({
          width: format.width,
          height: format.height,
          resolution: this.exportScale,
        })
      t.a = make()
      t.b = make()
      t.width = format.width
      t.height = format.height
      t.sprite.texture = t.a
    }
    // Las texturas de máscara también son del tamaño de la mesa.
    for (const view of this.views.values()) {
      if (view.offscreen) this.ensureOffscreen(view, format)
    }
  }

  /** Carga (o quita) el medio de una capa. Asíncrono: la textura tarda. */
  private async loadMedia(
    view: LayerView,
    url: string | null,
    mediaType: 'image' | 'video' = 'image',
  ) {
    view.loadedUrl = url
    if (view.sprite) {
      view.sprite.destroy()
      view.sprite = null
    }
    if (view.video) {
      view.video.pause()
      view.video.removeAttribute('src')
      view.video = null
    }
    if (!url) return

    const video = mediaType === 'video' ? await loadVideoElement(url) : null
    const texture = video ? videoTexture(video) : await loadTextureFromUrl(url)
    // Entre la petición y la respuesta la capa pudo cambiar de imagen o morir.
    if (view.loadedUrl !== url || view.container.destroyed) {
      texture.destroy()
      return
    }
    const sprite = new Sprite(texture)
    sprite.anchor.set(0.5)
    view.container.addChild(sprite)
    view.sprite = sprite
    view.video = video
    this.layoutView(view)
  }

  /**
   * Reconcilia los filtros de PixiJS de UNA capa. Solo los efectos de tipo
   * 'filter' tienen filtro; los 'transform' (escala/rotación) actúan sobre la
   * geometría en `update()`.
   */
  private syncFilters(view: LayerView, layer: LayerNode) {
    const ids = new Set(layer.effects.map((e) => e.id))
    for (const [id, entry] of view.filters) {
      if (!ids.has(id)) {
        entry.filter.destroy()
        view.filters.delete(id)
      }
    }
    for (const e of layer.effects) {
      if (EFFECT_MAP[e.type]?.kind !== 'filter') continue
      if (!view.filters.has(e.id)) {
        view.filters.set(e.id, { type: e.type, filter: createFilter(e.type) })
      }
    }

    // Rehacer la cadena solo si cambió de verdad (no en cada tirón del slider).
    const active = layer.effects.filter(
      (e) => e.enabled && EFFECT_MAP[e.type]?.kind === 'filter',
    )
    const chainKey = active.map((e) => e.id).join(',')
    if (chainKey === view.chainKey) return
    view.chainKey = chainKey
    view.container.filters = active.map((e) => view.filters.get(e.id)!.filter)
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
    // Offline manda el exportador: aquí no se toca ningún vídeo.
    if (!this.offline) {
      this.syncVideos(audioEngine.currentTime, useStore.getState().isPlaying)
    }
    const { format, layers } = useStore.getState()

    this.animate(layers, dt, format)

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
    const { loopEnabled, loopStart } = useStore.getState()
    const base = loopEnabled ? loopStart : 0
    for (const view of this.views.values()) {
      const video = view.video
      if (!video?.duration) continue
      const esperado = positiveMod(time - base, video.duration)
      if (!playing) {
        if (!video.paused) video.pause()
        if (Math.abs(video.currentTime - esperado) > 0.05) video.currentTime = esperado
        continue
      }

      if (video.paused) void video.play().catch(() => {})
      // Diferencia por el camino corto: si el vídeo va por 1.9 s y toca 0.05 s,
      // faltan 0.15 s hacia delante, no sobran 1.85 hacia atras.
      const desfase = wrapDiff(esperado - video.currentTime, video.duration)

      if (Math.abs(desfase) > 0.5) {
        // Salto gordo (un scrub, un cambio de bucle): se busca y punto.
        video.currentTime = esperado
        video.playbackRate = 1
      } else {
        // Desfases pequenos se corrigen ACELERANDO O FRENANDO, no buscando:
        // cada busqueda vacia el decodificador y, si el video va justo, el
        // remedio sale peor que la enfermedad.
        video.playbackRate = Math.max(0.5, Math.min(2, 1 + desfase * 1.5))
      }
    }
  }

  /**
   * Coloca los vídeos en un instante EXACTO y espera a que estén ahí.
   *
   * Lo usa el render offline: como no se reproduce nada, hay que buscar el
   * fotograma y esperar al evento `seeked`. El plazo de seguridad evita que un
   * navegador que no lo dispare (por ejemplo si ya estaba en ese punto) deje el
   * export colgado para siempre.
   */
  async seekVideos(time: number): Promise<void> {
    const { loopEnabled, loopStart } = useStore.getState()
    const base = loopEnabled ? loopStart : 0
    const esperas: Promise<void>[] = []

    for (const view of this.views.values()) {
      const video = view.video
      if (!video?.duration) continue
      const esperado = positiveMod(time - base, video.duration)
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
   * Señal de un efecto, ya moldeada: energía de su banda → ganancia →
   * envolvente con ataque/caída → umbral → curva. El resultado (0..1) es lo que
   * multiplica a la sensibilidad, y se publica para el medidor de la tarjeta.
   */
  private shapedSignal(fx: EffectInstance, dtSeconds: number): number {
    // La ganancia compensa lo flojo o comprimido que venga el tema; satura en 1
    // para que el resto de la cadena siga trabajando en 0..1.
    const raw = Math.min(1, audioEngine.getEnergy(fx.band.low, fx.band.high) * fx.shape.gain)
    effectRaw.set(fx.id, raw)
    const previous = this.envelopes.get(fx.id) ?? 0

    let level: number
    if (fx.shape.mode === 'trigger') {
      level = this.triggerLevel(fx, raw, previous, dtSeconds)
    } else {
      // Suavizado exponencial con constantes distintas al subir y al bajar: es
      // lo que separa un golpe seco (ataque corto, caída larga) de un temblor.
      const tau = (raw > previous ? fx.shape.attack : fx.shape.release) / 1000
      const k = tau > 0 ? 1 - Math.exp(-dtSeconds / tau) : 1
      level = previous + (raw - previous) * k
    }
    this.envelopes.set(fx.id, level)

    let signal = level
    // El umbral solo tiene sentido siguiendo la amplitud: en modo golpe ese
    // mismo mando es lo bruto que tiene que ser el golpe para disparar.
    if (fx.shape.mode === 'follow' && fx.shape.threshold > 0) {
      const th = fx.shape.threshold
      signal = level <= th ? 0 : (level - th) / (1 - th)
    }
    if (fx.shape.curve !== 1) signal = Math.pow(signal, fx.shape.curve)

    effectLevels.set(fx.id, signal)
    return signal
  }

  /**
   * Modo golpe: dispara a 1 cuando la energía SALTA por encima de su propia
   * media reciente, y cae con el tiempo de "caída".
   *
   * Se compara contra una media lenta y no contra un valor fijo porque así
   * funciona con cualquier tema, suene fuerte o flojo. El tiempo muerto evita
   * que un solo bombo dispare veinte veces seguidas.
   */
  private triggerLevel(
    fx: EffectInstance,
    raw: number,
    previous: number,
    dt: number,
  ): number {
    const slow = this.slowAverages.get(fx.id) ?? raw
    const k = 1 - Math.exp(-dt / 0.35)
    this.slowAverages.set(fx.id, slow + (raw - slow) * k)

    const jump = raw / (slow + 0.02)
    const needed = 1.15 + fx.shape.threshold * 2
    const sinceLast = this.t - (this.lastOnsets.get(fx.id) ?? -1)
    if (raw > 0.04 && jump > needed && sinceLast > 0.12) {
      this.lastOnsets.set(fx.id, this.t)
      return 1
    }
    return previous * Math.exp((-4 * dt) / Math.max(0.02, fx.shape.release / 1000))
  }

  /**
   * Aplica los efectos de un nivel del árbol y baja a los hijos.
   *
   * En una capa, las transformaciones mueven su sprite; en un grupo mueven el
   * contenedor entero, así que arrastran a todos sus hijos a la vez (y se
   * multiplican con las de ellos, como debe ser).
   */
  private animate(nodes: LayerNode[], dt: number, format: { width: number; height: number }) {
    for (const node of nodes) {
      const view = this.views.get(node.id)
      if (!view || !node.visible) continue

      let scaleMul = 1
      let rotation = 0
      let offsetX = 0 // en % del lienzo
      let offsetY = 0
      let trailSeconds: number | null = null
      let trailZoom = 1
      let trailSpin = 0

      for (const fx of node.effects) {
        if (!fx.enabled) continue
        const meta = EFFECT_MAP[fx.type]
        if (!meta) continue

        const signal = fx.amount > 0 ? this.shapedSignal(fx, dt) : 0
        const swing = ((signal * fx.amount) / 100) * (meta.max - meta.min)
        const value = Math.max(meta.min, Math.min(meta.max, fx.base + swing))

        if (meta.kind === 'transform') {
          if (fx.type === 'scale') scaleMul *= value
          else if (fx.type === 'rotate') rotation += (value * Math.PI) / 180
          else if (fx.type === 'posX') offsetX += value
          else if (fx.type === 'posY') offsetY += value
        } else if (meta.kind === 'trail') {
          if (fx.type === 'trail') trailSeconds = value
          else if (fx.type === 'trailZoom') trailZoom = value
          else if (fx.type === 'trailSpin') trailSpin = value
        } else {
          const entry = view.filters.get(fx.id)
          if (entry) applyParam(fx.type, entry.filter, value)
        }
      }

      const dx = (offsetX / 100) * format.width
      const dy = (offsetY / 100) * format.height

      if (isGroup(node)) {
        // El pivote ya está en el centro de la mesa: hay que devolverlo ahí
        // sumando el desplazamiento, o el grupo saldría descolocado.
        view.container.scale.set(scaleMul)
        view.container.rotation = rotation
        view.container.position.set(format.width / 2 + dx, format.height / 2 + dy)
        this.animate(node.children, dt, format)
      } else if (view.sprite) {
        view.sprite.scale.set(view.baseScale * scaleMul)
        view.sprite.rotation = rotation
        // La posición se recalcula entera cada fotograma (el centro del formato
        // más el desplazamiento), en vez de acumularse sobre la anterior.
        view.sprite.position.set(format.width / 2 + dx, format.height / 2 + dy)
      }

      // La estela se compone DESPUÉS de mover el contenido: así el rastro
      // recoge la posición de este fotograma, no la del anterior. Y después de
      // bajar a los hijos, para que un grupo acumule a sus hijos ya animados.
      if (trailSeconds !== null) {
        this.drawTrail(view, trailSeconds, dt, trailZoom, trailSpin)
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

  /** Ajusta el render a la resolución del formato y escala el canvas en pantalla. */
  resize() {
    const { format } = useStore.getState()
    this.app.renderer.resize(format.width, format.height)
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

  /** Tamaño del canvas en pantalla = ajuste-para-caber × zoom del usuario. */
  private applyCanvasSize() {
    const { format } = useStore.getState()
    const s = this.fitScale * this.viewZoom
    this.app.canvas.style.width = `${format.width * s}px`
    this.app.canvas.style.height = `${format.height * s}px`
  }

  /**
   * Pasa el lienzo a resolución 1 para que el export salga EXACTAMENTE a los
   * píxeles del formato: con `devicePixelRatio` 2 el lienzo mide el doble
   * (3840×2160 en un 16:9), que MediaRecorder no sostiene en tiempo real.
   */
  private useExportResolution(scale = 1) {
    const { format } = useStore.getState()
    this.exportPrevResolution = this.app.renderer.resolution
    this.exportScale = scale
    this.app.renderer.resize(format.width, format.height, scale)
    // Cambiar la escala invalida las texturas de estela y máscara. No basta con
    // rehacerlas: hay que volver a montar el árbol, porque los sprites y el
    // filtro de recorte siguen apuntando a las viejas (ya destruidas) y el
    // render se queda colgado.
    this.syncLayers(useStore.getState().layers)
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
  beginOffline(scale = 1): HTMLCanvasElement {
    this.offline = true
    for (const view of this.views.values()) view.video?.pause()
    this.app.ticker.stop()
    this.useExportResolution(scale)
    return this.app.canvas
  }

  /** Dibuja UN fotograma del render offline, avanzando el reloj interno `dt`. */
  renderFrame(dt: number) {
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
      // Cambiar la escala rehace las texturas de estela y máscara, y salen
      // VACÍAS: hay que dar un paso de animación (con dt 0, que no mueve nada)
      // para que se rellenen antes de leer el lienzo.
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
    this.app.renderer.resize(format.width, format.height, this.exportPrevResolution)
    this.syncLayers(useStore.getState().layers)
    for (const view of this.views.values()) this.layoutView(view)
    this.applyCanvasSize()
  }

  /** Zoom por pellizco: multiplica el zoom actual (acotado). */
  zoomBy(factor: number) {
    this.viewZoom = Math.max(0.15, Math.min(this.viewZoom * factor, 10))
    this.applyCanvasSize()
  }

  /** Restablece el zoom al ajuste que cabe. */
  resetZoom() {
    this.viewZoom = 1
    this.applyCanvasSize()
  }

  destroy() {
    this.app.destroy(true)
  }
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

/** Módulo que nunca devuelve negativo (el de JS sí, y rompería el bucle). */
function positiveMod(value: number, size: number): number {
  return ((value % size) + size) % size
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
