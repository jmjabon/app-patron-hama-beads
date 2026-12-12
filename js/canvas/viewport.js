import { BOARD_SIZE } from '../core/store.js';

export class CanvasViewport {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {Object} options
   * @param {'draw'|'view'} options.interactionMode - 'draw' (1 dedo pinta, 2 zoom/pan) | 'view' (1 dedo pan, tap selecciona)
   * @param {Function} options.onRender - callback para redibujar
   * @param {Function} [options.onStrokeStart] - (cell) => void
   * @param {Function} [options.onStrokeMove] - (cell) => void
   * @param {Function} [options.onStrokeEnd] - () => void
   * @param {Function} [options.onTap] - (cell, norm) => void
   */
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.interactionMode = options.interactionMode || 'view';
    this.onRender = options.onRender || (() => {});
    this.onStrokeStart = options.onStrokeStart || null;
    this.onStrokeMove = options.onStrokeMove || null;
    this.onStrokeEnd = options.onStrokeEnd || null;
    this.onTap = options.onTap || null;

    // Transformación: screen = grid * scale + offset
    this.scale = 12;
    this.minScale = 3;
    this.maxScale = 64;
    this.offsetX = 0;
    this.offsetY = 0;

    this.gridWidth = BOARD_SIZE;
    this.gridHeight = BOARD_SIZE;

    // Estado de punteros activos (PointerEvents)
    this.pointers = new Map();
    this.isDrawing = false;
    this.isPanning = false;
    this.pendingDrawTimer = null;
    this.pendingDrawStart = null;
    this.panLast = null;
    this.pinchLastDist = 0;
    this.pinchLastMid = null;
    this.tapCandidate = null;

    this._bindEvents();
    this.resize();
  }

  setGridSize(width, height) {
    this.gridWidth = Math.max(1, width);
    this.gridHeight = Math.max(1, height);
  }

  resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cssWidth = rect.width;
    this.cssHeight = rect.height;
    this.dpr = dpr;

    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.onRender();
  }

  /**
   * Centra y encaja todo el patrón en el área visible.
   */
  fitToGrid(padding = 24) {
    this.resize();
    if (!this.cssWidth || !this.cssHeight) return;

    const availW = Math.max(40, this.cssWidth - padding * 2);
    const availH = Math.max(40, this.cssHeight - padding * 2);
    this.scale = Math.max(
      this.minScale,
      Math.min(this.maxScale, Math.min(availW / this.gridWidth, availH / this.gridHeight))
    );

    this.offsetX = (this.cssWidth - this.gridWidth * this.scale) * 0.5;
    this.offsetY = (this.cssHeight - this.gridHeight * this.scale) * 0.5;
    this.onRender();
  }

  /**
   * Encuadra un cuadrante concreto de 57x57 pinchos (útil en la Guía de Montaje).
   */
  fitToBoard(col, row, padding = 28) {
    this.resize();
    if (!this.cssWidth || !this.cssHeight) return;

    const x0 = col * BOARD_SIZE;
    const y0 = row * BOARD_SIZE;
    const bw = Math.min(BOARD_SIZE, this.gridWidth - x0);
    const bh = Math.min(BOARD_SIZE, this.gridHeight - y0);

    const availW = Math.max(40, this.cssWidth - padding * 2);
    const availH = Math.max(40, this.cssHeight - padding * 2);
    this.scale = Math.max(
      this.minScale,
      Math.min(this.maxScale, Math.min(availW / bw, availH / bh))
    );

    this.offsetX = (this.cssWidth - bw * this.scale) * 0.5 - x0 * this.scale;
    this.offsetY = (this.cssHeight - bh * this.scale) * 0.5 - y0 * this.scale;
    this.onRender();
  }

  zoomAt(factor, screenX, screenY) {
    const prevScale = this.scale;
    const nextScale = Math.max(this.minScale, Math.min(this.maxScale, prevScale * factor));
    if (nextScale === prevScale) return;

    const gridX = (screenX - this.offsetX) / prevScale;
    const gridY = (screenY - this.offsetY) / prevScale;

    this.scale = nextScale;
    this.offsetX = screenX - gridX * nextScale;
    this.offsetY = screenY - gridY * nextScale;
    this.onRender();
  }

  screenToCell(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const gx = (sx - this.offsetX) / this.scale;
    const gy = (sy - this.offsetY) / this.scale;

    return {
      x: Math.floor(gx),
      y: Math.floor(gy),
      inBounds: gx >= 0 && gx < this.gridWidth && gy >= 0 && gy < this.gridHeight,
      normX: gx / this.gridWidth,
      normY: gy / this.gridHeight
    };
  }

  _bindEvents() {
    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onWheel = this._handleWheel.bind(this);
    this._onResize = () => this.resize();

    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('pointercancel', this._onPointerUp);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
    window.addEventListener('resize', this._onResize);
  }

  destroy() {
    this._clearPendingDraw();
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointercancel', this._onPointerUp);
    this.canvas.removeEventListener('wheel', this._onWheel);
    window.removeEventListener('resize', this._onResize);
  }

  _clearPendingDraw() {
    if (this.pendingDrawTimer) {
      clearTimeout(this.pendingDrawTimer);
      this.pendingDrawTimer = null;
    }
    this.pendingDrawStart = null;
  }

  _handlePointerDown(e) {
    e.preventDefault();
    this.canvas.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Si entra un segundo dedo, cancelamos cualquier intento de trazo y pasamos a pinch-to-zoom
    if (this.pointers.size >= 2) {
      this._clearPendingDraw();
      if (this.isDrawing) {
        this.isDrawing = false;
        this.onStrokeEnd?.();
      }
      this.isPanning = false;
      this.tapCandidate = null;
      this._initPinch();
      return;
    }

    // 1 dedo
    if (this.interactionMode === 'draw') {
      // Pequeño margen (40ms) para distinguir si el usuario está iniciando un pellizco con 2 dedos
      const startPos = { x: e.clientX, y: e.clientY };
      this.pendingDrawStart = startPos;
      this.pendingDrawTimer = setTimeout(() => {
        if (this.pointers.size === 1 && this.pendingDrawStart) {
          this.isDrawing = true;
          const cell = this.screenToCell(startPos.x, startPos.y);
          this.onStrokeStart?.(cell);
        }
        this.pendingDrawTimer = null;
      }, 40);
    } else {
      // Modo visualización: 1 dedo desplaza, toque rápido dispara onTap
      this.isPanning = true;
      this.panLast = { x: e.clientX, y: e.clientY };
      this.tapCandidate = { x: e.clientX, y: e.clientY, moved: false };
    }
  }

  _handlePointerMove(e) {
    if (!this.pointers.has(e.pointerId)) return;
    e.preventDefault();
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 2 dedos: pinch-to-zoom + desplazamiento simultáneo
    if (this.pointers.size === 2) {
      const [p1, p2] = Array.from(this.pointers.values());
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const mid = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };

      if (this.pinchLastDist > 0 && this.pinchLastMid) {
        const rect = this.canvas.getBoundingClientRect();
        // Desplazamiento del punto medio
        this.offsetX += mid.x - this.pinchLastMid.x;
        this.offsetY += mid.y - this.pinchLastMid.y;

        // Zoom anclado al punto medio entre ambos dedos
        const factor = dist / this.pinchLastDist;
        this.zoomAt(factor, mid.x - rect.left, mid.y - rect.top);
      }

      this.pinchLastDist = dist;
      this.pinchLastMid = mid;
      return;
    }

    // 1 dedo en modo dibujo
    if (this.interactionMode === 'draw') {
      if (this.pendingDrawStart && !this.isDrawing) {
        const moved = Math.hypot(
          e.clientX - this.pendingDrawStart.x,
          e.clientY - this.pendingDrawStart.y
        );
        if (moved > 5) {
          const startPos = this.pendingDrawStart;
          this._clearPendingDraw();
          this.isDrawing = true;
          this.onStrokeStart?.(this.screenToCell(startPos.x, startPos.y));
        }
      }

      if (this.isDrawing) {
        this.onStrokeMove?.(this.screenToCell(e.clientX, e.clientY));
      }
      return;
    }

    // 1 dedo en modo vista (pan)
    if (this.isPanning && this.panLast) {
      const dx = e.clientX - this.panLast.x;
      const dy = e.clientY - this.panLast.y;
      this.offsetX += dx;
      this.offsetY += dy;
      this.panLast = { x: e.clientX, y: e.clientY };

      if (
        this.tapCandidate &&
        Math.hypot(e.clientX - this.tapCandidate.x, e.clientY - this.tapCandidate.y) > 8
      ) {
        this.tapCandidate.moved = true;
      }

      this.onRender();
    }
  }

  _handlePointerUp(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);

    // Si era un toque rápido en modo dibujo antes de vencer los 40ms, pintamos el pincho
    if (this.interactionMode === 'draw' && this.pendingDrawStart && this.pointers.size === 0) {
      const pos = this.pendingDrawStart;
      this._clearPendingDraw();
      const cell = this.screenToCell(pos.x, pos.y);
      this.onStrokeStart?.(cell);
      this.onStrokeEnd?.();
      return;
    }

    if (this.isDrawing && this.pointers.size === 0) {
      this.isDrawing = false;
      this.onStrokeEnd?.();
    }

    if (this.interactionMode === 'view' && this.tapCandidate && !this.tapCandidate.moved && this.pointers.size === 0) {
      const cell = this.screenToCell(e.clientX, e.clientY);
      this.onTap?.(cell);
    }

    if (this.pointers.size < 2) {
      this.pinchLastDist = 0;
      this.pinchLastMid = null;
    }

    if (this.pointers.size === 0) {
      this.isPanning = false;
      this.panLast = null;
      this.tapCandidate = null;
    }
  }

  _initPinch() {
    const [p1, p2] = Array.from(this.pointers.values());
    this.pinchLastDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    this.pinchLastMid = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
  }

  _handleWheel(e) {
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    this.zoomAt(factor, e.clientX - rect.left, e.clientY - rect.top);
  }
}