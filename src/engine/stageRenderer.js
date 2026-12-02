import { getState, updateLayer, selectLayer, pushHistory } from './state.js';
import { CANVAS_W, CANVAS_H, COLORS } from './constants.js';
import { getWidthVariant } from './fontSets.js';
import { fitTextToBox } from './textFit.js';
import { layoutRichText, fitRichText, bodyWeights, hasMarkup } from './richText.js';
import { ensureFontsFor } from './fonts.js';
import { tintCanvas } from '../lib/recolor.js';
import { shadowMetrics } from './shadow.js';
import { gradientColorStops } from './gradient.js';
import { villalbaSrc, villalbaVariant } from '../templates/villalbaLogo.js';

const imageCache = new Map();
function loadImage(src) {
  if (!src) return Promise.resolve(null);
  if (imageCache.has(src)) return imageCache.get(src);
  const p = new Promise((resolve) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  imageCache.set(src, p);
  return p;
}

// Los logos y stickers grandes (miles de píxeles) se dibujan muy reducidos.
// Con la calidad de reducción por defecto el navegador se salta píxeles y los
// bordes salen en dientes de sierra; aquí se pide la de calidad alta en cada
// dibujo (pantalla y exportación).
function drawSmoothImage(ctx, shape) {
  ctx._context.imageSmoothingQuality = 'high';
  shape._sceneFunc(ctx);
}

const tintCache = new Map();
function tintedPin(src, color, duotone = false) {
  const key = `${src}|${color}|${duotone}`;
  if (tintCache.has(key)) return tintCache.get(key);
  const p = loadImage(src).then((img) => (img ? tintCanvas(img, color, 1, duotone) : null));
  if (tintCache.size > 12) tintCache.clear(); // los stickers grandes pesan decenas de MB
  tintCache.set(key, p);
  return p;
}

const LOGO_ASSETS = {
  'icon-on-white': './assets/logo/icon-on-white.png',
  'icon-on-black': './assets/logo/icon-on-black.png',
  'icon-on-red': './assets/logo/icon-on-red.png',
  'wordmark-on-white': './assets/logo/wordmark-on-white.png',
  'wordmark-on-black': './assets/logo/wordmark-on-black.png',
  'wordmark-on-red': './assets/logo/wordmark-on-red.png',
};

// Dos "kinds" de logo (solo icono / icono + nombre), cada uno con sus 3
// variantes de color según el fondo sobre el que se coloque.
export const LOGO_KINDS = [
  {
    key: 'icon',
    label: 'Solo icono',
    aspect: 1, // icon-on-*.png son cuadrados
    variants: [
      { key: 'icon-on-white', label: 'Sobre blanco', src: LOGO_ASSETS['icon-on-white'] },
      { key: 'icon-on-black', label: 'Sobre negro', src: LOGO_ASSETS['icon-on-black'] },
      { key: 'icon-on-red', label: 'Sobre rojo', src: LOGO_ASSETS['icon-on-red'] },
    ],
  },
  {
    key: 'wordmark',
    label: 'Con texto',
    aspect: 1310 / 4374, // alto/ancho de wordmark-on-*.png
    variants: [
      { key: 'wordmark-on-white', label: 'Sobre blanco', src: LOGO_ASSETS['wordmark-on-white'] },
      { key: 'wordmark-on-black', label: 'Sobre negro', src: LOGO_ASSETS['wordmark-on-black'] },
      { key: 'wordmark-on-red', label: 'Sobre rojo', src: LOGO_ASSETS['wordmark-on-red'] },
    ],
  },
];

// Logo de AJT para cada variante de fondo. 'full' es el nombre antiguo de
// 'icon-on-black' (plantillas/documentos guardados antes de tener variantes).
export function logoSrcFor(assetKey) {
  const key = assetKey === 'full' ? 'icon-on-black' : assetKey;
  return LOGO_ASSETS[key] || LOGO_ASSETS['icon-on-black'];
}

export function logoKindOf(assetKey) {
  const normalized = assetKey === 'full' ? 'icon-on-black' : assetKey;
  return normalized.startsWith('wordmark') ? 'wordmark' : 'icon';
}

// Pin de ubicación (recortado de los stickers reales en D:\ICONOS DE UBICACIÓN),
// con las mismas 3 variantes de color que el logo.
const PIN_ASSETS = {
  full: './assets/icons/location-pin-on-black.png',
  'pin-on-white': './assets/icons/location-pin-on-white.png', // pin negro, para fondos claros
  'pin-on-black': './assets/icons/location-pin-on-black.png', // pin blanco, para fondos oscuros
  'pin-on-red': './assets/icons/location-pin-on-red.png', // pin blanco, para fondos rojos
  'pin-red': './assets/icons/location-pin-red.png', // pin en rojo corporativo, para que haga juego con texto rojo
};

export const PIN_VARIANTS = [
  { key: 'pin-on-white', label: 'Sobre blanco', src: PIN_ASSETS['pin-on-white'] },
  { key: 'pin-on-black', label: 'Sobre negro', src: PIN_ASSETS['pin-on-black'] },
  { key: 'pin-on-red', label: 'Sobre rojo', src: PIN_ASSETS['pin-on-red'] },
];

export class StageRenderer {
  constructor(container, { onSelect } = {}) {
    this.container = container;
    this.onSelect = onSelect || (() => {});
    const { width, height } = this.canvasSize();
    this.stage = new window.Konva.Stage({
      container,
      width,
      height,
    });
    this.layer = new window.Konva.Layer();
    this.stage.add(this.layer);
    this.transformer = new window.Konva.Transformer({
      rotateAnchorOffset: 24,
      borderStroke: COLORS.red,
      anchorStroke: COLORS.red,
      anchorFill: '#ffffff',
      anchorSize: 10,
      ignoreStroke: true,
    });
    this.layer.add(this.transformer);
    this.nodes = new Map();

    this.stage.on('click tap', (e) => {
      if (e.target === this.stage) {
        selectLayer(null);
        this.onSelect(null);
      }
    });
  }

  // tamaño del lienzo del documento actual (cada plantilla/apartado puede
  // usar una proporción y resolución distinta: story 1080x1920, sticker
  // apaisado, foto en cualquier proporción, etc.)
  canvasSize() {
    const c = getState().canvas;
    return { width: (c && c.width) || CANVAS_W, height: (c && c.height) || CANVAS_H };
  }

  computeFitScale(wrapEl) {
    const padding = 32;
    const { width, height } = this.canvasSize();
    const availW = wrapEl.clientWidth - padding;
    const availH = wrapEl.clientHeight - padding;
    return Math.max(0.05, Math.min(availW / width, availH / height));
  }

  setScale(scale) {
    this.currentScale = scale;
    const { width, height } = this.canvasSize();
    this.stage.width(width * scale);
    this.stage.height(height * scale);
    this.stage.scale({ x: scale, y: scale });
    this.stage.draw();
  }

  // al cambiar de documento (plantilla con otro tamaño de lienzo) hay que
  // redimensionar el propio Stage de Konva, no solo su escala de zoom
  syncCanvasSize() {
    const { width, height } = this.canvasSize();
    this.stage.width(width * (this.currentScale || 1));
    this.stage.height(height * (this.currentScale || 1));
  }

  fitToContainer(wrapEl) {
    this.fitScale = this.computeFitScale(wrapEl);
    this.setScale(this.fitScale);
  }

  // render() es asíncrono (carga imágenes) y se llama desde muchos sitios a
  // la vez; si dos pasadas se solapaban, ambas veían "no hay nodo" y creaban
  // nodos duplicados. Ahora solo corre una pasada; las llamadas que llegan
  // mientras tanto se agrupan en UNA pasada extra con el estado más reciente.
  render() {
    if (this._renderPromise) {
      this._renderAgain = true;
      return this._renderPromise;
    }
    this._renderPromise = (async () => {
      try {
        do {
          this._renderAgain = false;
          await this.renderOnce();
        } while (this._renderAgain);
      } finally {
        this._renderPromise = null;
      }
    })();
    return this._renderPromise;
  }

  // Konva guarda las medidas de cada texto (ancho, saltos de línea) cuando
  // cambian sus atributos; si se midió con la fuente de reserva (Times) y
  // luego llega la buena, hay que forzar que vuelva a medir.
  remeasureText() {
    this.layer.find('Text').forEach((t) => { if (t._setTextData) t._setTextData(); });
    this.layer.batchDraw();
  }

  async renderOnce() {
    // nunca se dibuja con una tipografía sin descargar (saldría Times New Roman)
    if (await ensureFontsFor(getState)) this.remeasureText();
    const state = getState();
    const seen = new Set();

    for (const layerData of state.layers) {
      seen.add(layerData.id);
      let node = this.nodes.get(layerData.id);
      // una capa de texto cambia de forma de nodo Konva según el rol
      // (título = Text simple, cuerpo = Group de "runs" por la negrita
      // parcial); si el rol cambió desde la última vez, hay que reconstruir
      // el nodo en vez de actualizar uno del tipo equivocado.
      const expectedKind = layerData.type === 'text' ? `text-${this.isRunsText(layerData) ? 'runs' : 'plain'}` : layerData.type;
      if (node && node.getAttr('_kind') !== expectedKind) {
        node.destroy();
        this.nodes.delete(layerData.id);
        node = null;
      }
      if (!node) {
        node = await this.createNode(layerData);
        node.setAttr('_kind', expectedKind);
        this.nodes.set(layerData.id, node);
        this.layer.add(node);
        this.bindEvents(node, layerData.id, layerData);
      } else {
        await this.updateNode(node, layerData);
      }
      node.visible(layerData.visible !== false);
      this.applyShadow(node, layerData);
    }

    // eliminar nodos huérfanos
    for (const [id, node] of this.nodes.entries()) {
      if (!seen.has(id)) {
        node.destroy();
        this.nodes.delete(id);
      }
    }

    // reordenar según el array de capas (orden de dibujo)
    state.layers.forEach((l) => {
      const node = this.nodes.get(l.id);
      if (node) node.moveToTop();
    });
    this.transformer.moveToTop();
    this.syncPills();

    // selección
    if (state.selectedId && this.nodes.has(state.selectedId)) {
      const node = this.nodes.get(state.selectedId);
      const selectedData = state.layers.find((l) => l.id === state.selectedId);
      if (selectedData && (selectedData.type === 'background' || selectedData.type === 'frame' || selectedData.locked === true)) {
        // fondo y marco de "compartido": fijos, sin arrastre ni asas de
        // redimensión — solo se editan desde los controles del panel
        this.transformer.nodes([]);
        this.layer.draw();
        return;
      } else if (selectedData && (selectedData.cmpKind || selectedData.type === 'logo' || selectedData.type === 'pin' || selectedData.type === 'image')) {
        // logos e imágenes: solo por las esquinas y siempre proporcional (escala uniforme, nunca se deforma)
        this.transformer.enabledAnchors(['top-left', 'top-right', 'bottom-left', 'bottom-right']);
        this.transformer.rotateEnabled(true);
        this.transformer.keepRatio(true);
      } else {
        this.transformer.enabledAnchors([
          'top-left', 'top-center', 'top-right',
          'middle-left', 'middle-right',
          'bottom-left', 'bottom-center', 'bottom-right',
        ]);
        this.transformer.rotateEnabled(true);
        this.transformer.keepRatio(false);
      }
      this.transformer.nodes([node]);
    } else {
      this.transformer.nodes([]);
    }

    this.layer.draw();
  }

  // Límites de la TINTA real del texto (en coordenadas locales del grupo),
  // midiendo píxeles: la caja de Konva reserva hueco para descendentes
  // (g, p, q) y el margen de la pastila quedaba más grande abajo que arriba.
  // Se cachea por contenido, así que arrastrar no vuelve a medir.
  // Caja de la tinta real de un texto (un Konva.Text o un grupo de "runs"),
  // relativa a su origen: se rasteriza a media resolución y se cachea
  inkBounds(node) {
    const runs = (node.getChildren ? node.getChildren() : [node]).filter((t) => t.text && t.text().trim());
    if (!runs.length) return null;
    const key = runs.map((t) => `${t.text()}|${t.x()}|${t.y()}|${t.width()}|${t.fontSize()}|${t.fontFamily()}|${t.fontStyle()}|${t.letterSpacing()}`).join('¦');
    if (node.getAttr('_inkKey') === key) return node.getAttr('_ink');
    const ratio = 0.5;
    const clone = node.clone({ x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, offsetX: 0, offsetY: 0 });
    const box = clone.getClientRect();
    const canvas = clone.toCanvas({ pixelRatio: ratio });
    clone.destroy();
    const W = canvas.width, H = canvas.height;
    const data = canvas.getContext('2d').getImageData(0, 0, W, H).data;
    let minX = W, minY = H, maxX = -1, maxY = -1;
    let inked = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (data[(y * W + x) * 4 + 3] > 40) {
          inked++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          maxY = y;
        }
      }
    }
    // un texto nunca cubre casi toda su caja: si lo parece, el navegador ha
    // alterado la lectura de píxeles (protección contra el rastreo) y se usa la caja
    const unreliable = inked > W * H * 0.9;
    const ink = maxX < 0 ? null : unreliable ? {
      minX: box.x, minY: box.y, maxX: box.x + box.width, maxY: box.y + box.height,
    } : {
      minX: box.x + minX / ratio, minY: box.y + minY / ratio,
      maxX: box.x + (maxX + 1) / ratio, maxY: box.y + (maxY + 1) / ratio,
    };
    node.setAttr('_inkKey', key);
    node.setAttr('_ink', ink);
    return ink;
  }

  // Pastilla de fondo: rectángulo redondeado que envuelve sus capas objetivo
  // (un texto, o pin + texto en la ubicación) más su margen. Los textos
  // cuentan por su tinta real; las imágenes (el pin), por su caja. Los
  // stickers con pastilla no giran.
  syncPills() {
    const state = getState();
    for (const d of state.layers) {
      if (d.type !== 'pill') continue;
      const rect = this.nodes.get(d.id);
      if (!rect) continue;
      const targets = (d.targetIds || [d.targetId]).map((id) => this.nodes.get(id)).filter(Boolean);
      let box = null;
      for (const t of targets) {
        const isText = t.getChildren || t.getClassName() === 'Text';
        const ink = isText ? this.inkBounds(t) : { minX: 0, minY: 0, maxX: t.width(), maxY: t.height() };
        if (!ink) continue;
        const b = { minX: t.x() + ink.minX, minY: t.y() + ink.minY, maxX: t.x() + ink.maxX, maxY: t.y() + ink.maxY };
        box = box ? {
          minX: Math.min(box.minX, b.minX), minY: Math.min(box.minY, b.minY),
          maxX: Math.max(box.maxX, b.maxX), maxY: Math.max(box.maxY, b.maxY),
        } : b;
      }
      if (!box) { rect.visible(false); continue; }
      const pad = d.padding || 0;
      const w = box.maxX - box.minX + pad * 2;
      const h = box.maxY - box.minY + pad * 2;
      rect.setAttrs({
        x: box.minX - pad, y: box.minY - pad,
        rotation: 0, scaleX: 1, scaleY: 1, offsetX: 0, offsetY: 0,
        width: w, height: h,
        // roundness: 0 = esquinas rectas, 1 = extremos totalmente redondos
        cornerRadius: d.roundness != null ? (d.roundness * Math.min(w, h)) / 2 : Math.min(d.cornerRadius || 0, h / 2, w / 2),
        fill: d.color || COLORS.red,
        visible: d.visible !== false && targets.every((t) => t.visible()),
      });
    }
  }

  bindEvents(node, id, layerData) {
    if (layerData.pannable) { this.bindPan(node, id); return; }
    const isFixed = layerData.type === 'background' || layerData.type === 'frame' || layerData.locked === true;
    node.draggable(!isFixed);
    if (isFixed) {
      // fondo sólido y marco de "compartido": completamente fijos, no se
      // arrastran ni se transforman con asas — solo se seleccionan (para
      // editar color/proporción desde el panel) o se desactivan.
      node.on('click tap', (e) => {
        e.cancelBubble = true;
        selectLayer(id);
        this.onSelect(id);
      });
      return;
    }
    // red de seguridad: ninguna capa puede acabar tan lejos del lienzo que
    // se vuelva irrecuperable (p. ej. por un conflicto táctil de arrastre).
    // Se permite salir hasta un lienzo de margen en cada dirección.
    const { width: cw, height: ch } = this.canvasSize();
    const clampX = (v) => Math.min(cw + cw, Math.max(-cw, v));
    const clampY = (v) => Math.min(ch + ch, Math.max(-ch, v));

    node.dragBoundFunc((pos) => ({ x: clampX(pos.x), y: clampY(pos.y) }));
    // la pastila de fondo sigue al texto en vivo
    node.on('dragmove transform', () => { this.syncPills(); });
    node.on('dragstart', () => { pushHistory(); });
    node.on('dragend', () => {
      updateLayer(id, { x: clampX(node.x()), y: clampY(node.y()) }, { history: false });
    });
    node.on('transformstart', () => { pushHistory(); });
    node.on('transformend', () => {
      const patch = {
        y: clampY(node.y()),
        rotation: node.rotation(),
      };
      const minSize = layerData.type === 'text' ? 20 : 4;
      patch.width = Math.max(minSize, node.width() * node.scaleX());
      patch.height = Math.max(minSize, node.height() * node.scaleY());
      patch.x = clampX(node.x());
      // stickers de «Imagen + stickers»: al escalar, el texto crece con la caja
      const cur = getState().layers.find((l) => l.id === id);
      if (cur && (cur.cmpKind === 'title' || cur.cmpKind === 'body')) {
        const k = Math.abs(node.scaleX());
        patch.fontSize = cur.fontSize * k;
        if (cur.letterSpacing) patch.letterSpacing = cur.letterSpacing * k;
        if (cur.cmpCapH) patch.cmpCapH = cur.cmpCapH * k;
        if (cur.lineWidth) patch.lineWidth = cur.lineWidth * k;
      }
      // al resetear la escala a 1 hay que fijar también el ancho/alto reales
      // del nodo al nuevo tamaño calculado; si no, el nodo "salta" de vuelta
      // a su tamaño original en cuanto sueltas (la escala vuelve a 1 pero el
      // width/height del nodo seguía siendo el de antes del arrastre).
      node.scaleX(1);
      node.scaleY(1);
      node.size({ width: patch.width, height: patch.height });
      node.position({ x: patch.x, y: patch.y });
      this.layer.batchDraw();
      updateLayer(id, patch, { history: false });
      // recalcula todo desde el estado (p. ej. el reajuste del texto si el
      // cuerpo tiene negrita parcial) sin esperar a la próxima acción de UI
      this.render();
    });
    node.on('click tap', (e) => {
      e.cancelBubble = true;
      selectLayer(id);
      this.onSelect(id);
    });
  }

  // Foto con encuadre movible (fondo del Diario Socialista): la caja se queda
  // donde está y al arrastrar se mueve la foto dentro de ella, hasta donde llega
  // lo que sobra (nunca deja huecos vacíos).
  bindPan(node, id) {
    node.draggable(true);
    const imageNode = () => node.findOne('.img');
    let start = null;
    node.on('dragstart', () => {
      const d = getState().layers.find((l) => l.id === id);
      start = d ? { x: node.x(), y: node.y(), panX: d.panX ?? 0.5, panY: d.panY ?? 0.5 } : null;
      pushHistory();
    });
    node.on('dragmove', () => {
      if (!start) return;
      const dx = node.x() - start.x;
      const dy = node.y() - start.y;
      node.position({ x: start.x, y: start.y });
      const d = getState().layers.find((l) => l.id === id);
      const img = imageNode() && imageNode().image();
      if (!d || !img) return;
      // lo que sobra de foto por cada lado, en píxeles del lienzo
      const scale = Math.max(d.width / img.width, d.height / img.height) * Math.max(1, d.zoom || 1);
      const extraX = img.width * scale - d.width;
      const extraY = img.height * scale - d.height;
      const clamp = (v) => Math.min(1, Math.max(0, v));
      // arrastrar a la derecha enseña más de la parte izquierda de la foto
      const patch = {
        panX: extraX > 0 ? clamp(start.panX - dx / extraX) : 0.5,
        panY: extraY > 0 ? clamp(start.panY - dy / extraY) : 0.5,
      };
      updateLayer(id, patch, { history: false });
      this.applyCover(imageNode(), img, { ...d, ...patch });
      this.layer.batchDraw();
    });
    node.on('dragend', () => { start = null; });
    node.on('click tap', (e) => {
      e.cancelBubble = true;
      selectLayer(id);
      this.onSelect(id);
    });
  }

  async createNode(layerData) {
    switch (layerData.type) {
      case 'image': return this.createImageNode(layerData);
      case 'logo': return this.createLogoNode(layerData);
      case 'pin': return this.createLogoNode(layerData);
      case 'text': return this.createTextNode(layerData);
      case 'frame': return this.createFrameNode(layerData);
      case 'gradient': return this.createGradientNode(layerData);
      case 'background': return this.createBackgroundNode(layerData);
      case 'pill': return new window.Konva.Rect({ listening: false });
      default: return new window.Konva.Group();
    }
  }

  // Sombra difusa de los stickers (ajustable en «Imagen + stickers»). Los grupos
  // (cuerpo de texto, imágenes) no tienen sombra propia: va en cada pieza.
  applyShadow(node, d) {
    if (d.shadowOn === undefined && !node.getAttr('_shadowed')) return;
    const { width, height } = this.canvasSize();
    // shadowBase: en los stickers el lienzo crece para que quepa la sombra, así
    // que el tamaño de la sombra se mide sobre el contenido, no sobre el lienzo
    const m = shadowMetrics(d, d.shadowBase || Math.min(width, height));
    const on = !!d.shadowOn && !this.coveredByPill(d);
    const leaves = node.getType() === 'Shape' ? [node] : node.find((n) => n.getType() === 'Shape' && n.name() !== 'placeholder' && n.name() !== 'placeholderLabel');
    leaves.forEach((leaf) => {
      if (on) {
        leaf.setAttrs({ shadowEnabled: true, shadowColor: '#000000', shadowBlur: m.blur, shadowOpacity: m.opacity, shadowOffsetX: 0, shadowOffsetY: m.dist });
      } else {
        leaf.shadowEnabled(false);
      }
    });
    node.setAttr('_shadowed', on);
  }
  // con la pastilla visible, la sombra la lleva ella (no el texto ni el pin de encima)
  coveredByPill(d) {
    if (d.type === 'pill') return false;
    return getState().layers.some((p) => p.type === 'pill' && p.visible !== false && (p.targetId === d.id || (p.targetIds || []).includes(d.id)));
  }

  async updateNode(node, layerData) {
    switch (layerData.type) {
      case 'image': return this.updateImageNode(node, layerData);
      case 'logo': return this.updateLogoNode(node, layerData);
      case 'pin': return this.updateLogoNode(node, layerData);
      case 'text': return this.updateTextNode(node, layerData);
      case 'frame': return this.updateFrameNode(node, layerData);
      case 'gradient': return this.updateGradientNode(node, layerData);
      case 'background': return this.updateBackgroundNode(node, layerData);
      case 'pill': return null; // se coloca en syncPills(), cuando el texto ya está actualizado
      default: return null;
    }
  }

  // ---- IMAGE ----
  // una imagen con "tint" (sticker de la galería en un color de marca) se pinta de ese color
  imageKey(d) { return d.tint && d.src ? `${d.src}|tint:${d.tint}|${d.tintDuotone ? 1 : 0}` : d.src; }
  loadImageFor(d) { return d.tint && d.src ? tintedPin(d.src, d.tint, d.tintDuotone) : loadImage(d.src); }
  async createImageNode(d) {
    const img = await this.loadImageFor(d);
    const group = new window.Konva.Group({
      x: d.x, y: d.y, width: d.width, height: d.height, rotation: d.rotation || 0,
    });
    const placeholder = new window.Konva.Rect({
      width: d.width, height: d.height,
      cornerRadius: d.cornerRadius || 0,
      fill: 'rgba(255,255,255,0.06)',
      stroke: '#666', strokeWidth: 2, dash: [8, 8],
      name: 'placeholder',
      visible: !img,
    });
    // texto del hueco vacío: propio de la capa si lo trae (p. ej. «+ foto de
    // fondo», abajo para no pisar el hueco del titular que va encima)
    const label = new window.Konva.Text({
      text: d.placeholderText || '+ imagen', fontSize: 24, fill: '#888',
      width: d.width, height: d.height, align: 'center', verticalAlign: d.placeholderAlign || 'middle', padding: d.placeholderAlign ? 48 : 0,
      name: 'placeholderLabel', visible: !img,
    });
    const image = new window.Konva.Image({
      image: img || undefined,
      width: d.width, height: d.height,
      cornerRadius: d.cornerRadius || 0,
      name: 'img', visible: !!img,
      sceneFunc: drawSmoothImage,
    });
    // brillo: "darken" (0–1) oscurece la foto con una capa negra encima
    const shade = new window.Konva.Rect({
      width: d.width, height: d.height, cornerRadius: d.cornerRadius || 0,
      fill: '#000000', opacity: d.darken || 0, name: 'shade', listening: false,
      visible: !!img && (d.darken || 0) > 0,
    });
    group.add(placeholder, label, image, shade);
    group.setAttr('_src', this.imageKey(d));
    if (img) this.applyCover(image, img, d);
    return group;
  }
  async updateImageNode(group, d) {
    group.position({ x: d.x, y: d.y });
    group.size({ width: d.width, height: d.height });
    group.rotation(d.rotation || 0);
    const placeholder = group.findOne('.placeholder');
    const label = group.findOne('.placeholderLabel');
    const image = group.findOne('.img');
    placeholder.size({ width: d.width, height: d.height });
    placeholder.cornerRadius(d.cornerRadius || 0);
    label.size({ width: d.width, height: d.height });
    image.size({ width: d.width, height: d.height });
    image.cornerRadius(d.cornerRadius || 0);
    const shade = group.findOne('.shade');
    shade.setAttrs({ width: d.width, height: d.height, cornerRadius: d.cornerRadius || 0, opacity: d.darken || 0 });

    if (group.getAttr('_src') !== this.imageKey(d)) {
      const img = await this.loadImageFor(d);
      group.setAttr('_src', this.imageKey(d));
      image.image(img || undefined);
      const has = !!img;
      placeholder.visible(!has);
      label.visible(!has);
      image.visible(has);
      shade.visible(has && (d.darken || 0) > 0);
      if (img) this.applyCover(image, img, d);
    } else if (image.image()) {
      this.applyCover(image, image.image(), d);
      shade.visible((d.darken || 0) > 0);
    }
  }
  // 'cover': la foto llena la caja y se recorta lo que sobra. zoom (≥ 1) la
  // acerca; panX/panY (0–1, 0,5 = centrada) eligen qué parte se ve
  applyCover(node, img, d) {
    if (!img) return;
    node.setAttr('_src', d.src);
    if (d.fit === 'cover') {
      const scale = Math.max(d.width / img.width, d.height / img.height) * Math.max(1, d.zoom || 1);
      const cw = d.width / scale;
      const ch = d.height / scale;
      node.crop({
        x: (img.width - cw) * (d.panX ?? 0.5),
        y: (img.height - ch) * (d.panY ?? 0.5),
        width: cw,
        height: ch,
      });
    } else {
      node.crop(null);
    }
  }

  // ---- LOGO / PIN (icono con variantes de color intercambiables) ----
  assetMapFor(d) {
    return d.type === 'pin' ? PIN_ASSETS : LOGO_ASSETS;
  }
  // Imagen del logo/pin. Si el pin lleva "tint" (stickers de ubicación), se
  // tiñe el pin blanco del color exacto del texto, sea cual sea: antes solo
  // había PNG para blanco/rojo/negro y con cualquier otro color el pin se
  // quedaba rojo aunque el texto cambiara.
  async loadLogoImage(d) {
    const assets = this.assetMapFor(d);
    if (d.type === 'pin' && d.tint) return tintedPin(PIN_ASSETS['pin-on-black'], d.tint);
    if (d.villalba) return loadImage(villalbaSrc(villalbaVariant(d, getState().layers), d.villalbaLayout));
    if (d.type === 'logo') return loadImage(logoSrcFor(d.asset));
    return loadImage(assets[d.asset] || assets.full);
  }
  logoImageKey(d) {
    // el de Villalba cambia de PNG al cambiar el color del fondo
    if (d.villalba) return `villalba:${d.villalbaLayout}:${villalbaVariant(d, getState().layers)}`;
    return d.type === 'pin' && d.tint ? `tint:${d.tint}` : d.asset;
  }
  async createLogoNode(d) {
    const img = await this.loadLogoImage(d);
    const node = new window.Konva.Image({
      image: img || undefined,
      x: d.x, y: d.y, width: d.width, height: d.height,
      rotation: d.rotation || 0,
      sceneFunc: drawSmoothImage,
    });
    node.setAttr('_asset', this.logoImageKey(d));
    return node;
  }
  async updateLogoNode(node, d) {
    const key = this.logoImageKey(d);
    if (node.getAttr('_asset') !== key) {
      const img = await this.loadLogoImage(d);
      node.image(img || undefined);
      node.setAttr('_asset', key);
    }
    node.position({ x: d.x, y: d.y });
    node.size({ width: d.width, height: d.height });
    node.rotation(d.rotation || 0);
  }

  // ---- TEXT ----
  computeFont(d) {
    const isTitle = d.role === 'title';
    // peso: explícito (d.weight) > negrita simple > por defecto según rol
    const weight = d.weight || (isTitle ? 800 : (d.bold ? 700 : 400));
    // ancho: explícito (d.widthVariant) > por defecto según rol
    const widthKey = d.widthVariant || (isTitle ? 'extracondensed' : 'normal');
    const variant = getWidthVariant(widthKey);
    const family = d.italic ? variant.familyItalic : variant.family;
    return { weight, family };
  }
  resolveFontSize(d) {
    if (!d.autoFit) {
      const size = d.fontSize || 48;
      if (d.fixedSize) return size; // stickers de «Imagen + stickers»: tamaño exacto
      // Con el tamaño fijo de la plantilla el texto puede no caber en la caja
      // (se recortaba): se reduce lo justo para que quepa. Los stickers, cuya
      // caja ya se calcula a medida, no cambian.
      if (d.locked) return size;
      // el título conserva las líneas que la plantilla le reserva a su tamaño
      // de diseño (una, normalmente) en vez de partirse en dos y pisar el cuerpo
      const maxLines = Math.max(1, Math.floor(d.height / (size * 1.08)));
      return this.fitSize(d, size, maxLines);
    }
    return this.fitSize(d, d.role === 'title' ? 160 : 90);
  }
  // Mayor tamaño (hasta maxSize) con el que el texto cabe en la caja de la capa
  fitSize(d, maxSize, maxLines = Infinity) {
    const { weight, family } = this.computeFont(d);
    if (this.isRunsText(d)) {
      const variant = this.runsVariant(d);
      return fitRichText({
        text: d.text || '',
        box: { width: d.width, height: d.height },
        fontFamily: variant.family,
        fontFamilyItalic: variant.familyItalic,
        italic: !!d.italic,
        normalWeight: bodyWeights(d).normal,
        boldWeight: bodyWeights(d).bold,
        align: d.align || 'left',
        letterSpacing: d.letterSpacing || 0,
        minSize: 12,
        maxSize,
      }).fontSize;
    }
    const fit = fitTextToBox({
      text: d.text || '',
      box: { width: d.width, height: d.height },
      fontFamily: family,
      fontWeight: weight,
      italic: !!d.italic,
      minSize: 12,
      maxSize,
      maxLines,
    });
    return fit.fontSize;
  }

  // el título es un único Konva.Text (nunca lleva negrita parcial)
  createTitleTextNode(d) {
    const { weight, family } = this.computeFont(d);
    const fontSize = this.resolveFontSize(d);
    return new window.Konva.Text({
      x: d.x, y: d.y, width: d.width, height: d.height,
      text: d.text || '',
      fontSize,
      fontFamily: family,
      // el canvas 2D de Chrome necesita la palabra "italic" explícita en el
      // string de fuente para aplicar la inclinación del @font-face; solo
      // con el descriptor font-style:oblique en el @font-face no basta.
      fontStyle: `${d.italic ? 'italic ' : ''}${weight}`,
      fill: d.color || '#ffffff',
      align: d.align || 'left',
      verticalAlign: 'top',
      lineHeight: 1.08,
      letterSpacing: d.letterSpacing || 0,
      wrap: 'word',
      rotation: d.rotation || 0,
    });
  }
  updateTitleTextNode(node, d) {
    const { weight, family } = this.computeFont(d);
    const fontSize = this.resolveFontSize(d);
    node.setAttrs({
      x: d.x, y: d.y, width: d.width, height: d.height,
      text: d.text || '',
      fontSize,
      fontFamily: family,
      fontStyle: `${d.italic ? 'italic ' : ''}${weight}`,
      fill: d.color || '#ffffff',
      align: d.align || 'left',
      letterSpacing: d.letterSpacing || 0,
      rotation: d.rotation || 0,
    });
  }

  // el cuerpo se renderiza siempre como un grupo de "runs" (permite negrita parcial con **así**)
  // El cuerpo se dibuja siempre por "runs" (trozos con negrita, color o letra
  // propios); el título, solo cuando lleva esas marcas (si no, un Konva.Text simple)
  isRunsText(d) {
    return d.role !== 'title' || hasMarkup(d.text);
  }
  runsVariant(d) {
    return getWidthVariant(d.widthVariant || (d.role === 'title' ? 'extracondensed' : 'normal'));
  }
  buildBodyRuns(group, d) {
    const fontSize = this.resolveFontSize(d);
    const { normal: normalWeight, bold: boldWeight } = bodyWeights(d);
    const variant = this.runsVariant(d);
    const isTitle = d.role === 'title';
    const letterSpacing = d.letterSpacing || 0;
    const layout = layoutRichText({
      text: d.text || '',
      box: { width: d.width, height: d.height },
      fontFamily: variant.family,
      fontFamilyItalic: variant.familyItalic,
      italic: !!d.italic,
      normalWeight,
      boldWeight,
      fontSize,
      align: d.align || 'left',
      letterSpacing,
    });
    group.destroyChildren();
    layout.runs.forEach((run) => {
      if (!run.text.trim() && !/\s/.test(run.text)) return;
      // cada trozo con su color ([rojo]…) o el de la capa
      const fill = run.color || d.color || '#ffffff';
      group.add(new window.Konva.Text({
        x: run.x, y: run.y + run.dy,
        text: run.text,
        fontSize,
        fontFamily: run.family,
        fontStyle: `${d.italic ? 'italic ' : ''}${run.weight}`,
        fill,
        // mismo alto de línea que el título simple, para que no se mueva al poner marcas
        ...(isTitle ? { lineHeight: 1.08, letterSpacing } : {}),
        // familias sin un corte más grueso (Thunder, Black Condensed, PP
        // Playground, o ya en Bold): la negrita se simula con un trazo del mismo color
        ...(run.fauxBold ? { stroke: fill, strokeWidth: fontSize * 0.018, lineJoin: 'round' } : {}),
      }));
    });
  }
  createBodyTextNode(d) {
    const group = new window.Konva.Group({
      x: d.x, y: d.y, width: d.width, height: d.height, rotation: d.rotation || 0,
    });
    this.buildBodyRuns(group, d);
    return group;
  }
  updateBodyTextNode(group, d) {
    group.position({ x: d.x, y: d.y });
    group.size({ width: d.width, height: d.height });
    group.rotation(d.rotation || 0);
    this.buildBodyRuns(group, d);
  }

  createTextNode(d) {
    return this.isRunsText(d) ? this.createBodyTextNode(d) : this.createTitleTextNode(d);
  }
  updateTextNode(node, d) {
    if (this.isRunsText(d)) this.updateBodyTextNode(node, d);
    else this.updateTitleTextNode(node, d);
  }

  // ---- FRAME (marco guía de "compartido") ----
  createFrameNode(d) {
    const group = new window.Konva.Group({
      x: d.x, y: d.y, rotation: d.rotation || 0,
    });
    const rect = new window.Konva.Rect({
      width: d.width, height: d.height,
      cornerRadius: d.cornerRadius || 0,
      fill: COLORS.red,
      name: 'rect',
    });
    const labelBg = new window.Konva.Rect({
      x: 10, y: 10, width: 170, height: 34,
      fill: 'rgba(20,20,20,0.75)', cornerRadius: 6,
      name: 'labelBg',
    });
    const label = new window.Konva.Text({
      text: `compartido ${d.ratioKey}`,
      fontSize: 20,
      fontFamily: getWidthVariant('normal').family,
      fill: '#ffffff',
      x: 18, y: 17,
      name: 'label',
    });
    group.add(rect);
    group.add(labelBg);
    group.add(label);
    group.width(d.width);
    group.height(d.height);
    return group;
  }
  updateFrameNode(node, d) {
    node.position({ x: d.x, y: d.y });
    node.rotation(d.rotation || 0);
    node.width(d.width);
    node.height(d.height);
    const rect = node.findOne('.rect');
    rect.size({ width: d.width, height: d.height });
    rect.cornerRadius(d.cornerRadius || 0);
    const label = node.findOne('.label');
    label.text(`compartido ${d.ratioKey}`);
    const labelBg = node.findOne('.labelBg');
    labelBg.width(Math.max(120, label.width() + 16));
  }

  // ---- BACKGROUND (color sólido) ----
  createBackgroundNode(d) {
    return new window.Konva.Rect({
      x: d.x, y: d.y, width: d.width, height: d.height,
      rotation: d.rotation || 0,
      fill: d.color || '#ffffff',
    });
  }
  updateBackgroundNode(node, d) {
    node.position({ x: d.x, y: d.y });
    node.size({ width: d.width, height: d.height });
    node.rotation(d.rotation || 0);
    node.fill(d.color || '#ffffff');
  }

  // ---- GRADIENT ----
  createGradientNode(d) {
    const node = new window.Konva.Rect({
      x: d.x, y: d.y, width: d.width, height: d.height,
      rotation: d.rotation || 0,
    });
    this.applyGradientFill(node, d);
    return node;
  }
  updateGradientNode(node, d) {
    node.position({ x: d.x, y: d.y });
    node.size({ width: d.width, height: d.height });
    node.rotation(d.rotation || 0);
    this.applyGradientFill(node, d);
  }
  applyGradientFill(node, d) {
    node.fillLinearGradientStartPoint({ x: 0, y: 0 });
    node.fillLinearGradientEndPoint({ x: 0, y: d.height });
    node.fillLinearGradientColorStops(gradientColorStops(d, hexToRgba));
  }
}

function hexToRgba(hex, alpha) {
  const h = hex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

// Capas cuyo layer.exportable === false se ocultan durante la captura
// (fondos de referencia, guías como el marco de "compartido", etc.)
function hideNonExportable(stageRenderer, state) {
  const hiddenNodes = [];
  for (const l of state.layers) {
    if (l.exportable === false || l.type === 'frame') { // el marco de "compartido" es solo una guía: nunca se exporta
      const node = stageRenderer.nodes.get(l.id);
      if (node && node.visible()) { hiddenNodes.push(node); node.visible(false); }
    }
  }
  return hiddenNodes;
}

// Los avisos "+ imagen" de las capas de imagen sin foto son solo una ayuda
// visual del editor: nunca deben aparecer en el PNG exportado.
function hidePlaceholders(stageRenderer) {
  const shapes = stageRenderer.layer.find('.placeholder, .placeholderLabel');
  const hidden = [];
  shapes.forEach((s) => { if (s.visible()) { hidden.push(s); s.visible(false); } });
  return hidden;
}

function captureStage(stageRenderer) {
  const hiddenPlaceholders = hidePlaceholders(stageRenderer);
  stageRenderer.layer.draw();
  const dataURL = stageRenderer.stage.toDataURL({
    pixelRatio: 1 / stageRenderer.stage.scaleX(),
    mimeType: 'image/png',
  });
  hiddenPlaceholders.forEach((s) => s.visible(true));
  return dataURL;
}

// Modo A: todos los elementos exportables fusionados en un único PNG.
export async function exportPNG(stageRenderer) {
  const state = getState();
  const hidden = hideNonExportable(stageRenderer, state);
  stageRenderer.transformer.nodes([]);
  stageRenderer.layer.draw();

  const dataURL = captureStage(stageRenderer);

  hidden.forEach((n) => n.visible(true));
  stageRenderer.layer.draw();
  return dataURL;
}

// Modo B: un PNG independiente por cada capa exportable, todos del mismo
// tamaño de lienzo (1080x1920) y con el resto transparente, para que
// conserven su posición relativa si luego se recomponen.
export async function exportLayersSeparately(stageRenderer) {
  const state = getState();
  const exportableLayers = state.layers.filter((l) => l.exportable !== false && l.visible !== false && l.type !== 'frame');
  const originalVisibility = new Map();
  state.layers.forEach((l) => {
    const node = stageRenderer.nodes.get(l.id);
    if (node) originalVisibility.set(l.id, node.visible());
  });

  stageRenderer.transformer.nodes([]);
  const results = [];
  for (const l of exportableLayers) {
    state.layers.forEach((other) => {
      const node = stageRenderer.nodes.get(other.id);
      if (node) node.visible(other.id === l.id);
    });
    stageRenderer.layer.draw();
    results.push({ id: l.id, name: l.name, dataURL: captureStage(stageRenderer) });
  }

  // restaurar visibilidad original
  state.layers.forEach((l) => {
    const node = stageRenderer.nodes.get(l.id);
    if (node) node.visible(originalVisibility.get(l.id) !== false);
  });
  stageRenderer.layer.draw();

  return results;
}
