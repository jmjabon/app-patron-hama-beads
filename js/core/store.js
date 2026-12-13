export const BOARD_SIZE = 57; // 57x57 pinchos por placa (15x15 cm en Hama Mini)

export function rgbToLab([r, g, b]) {
  let sr = r / 255;
  let sg = g / 255;
  let sb = b / 255;

  sr = sr > 0.04045 ? Math.pow((sr + 0.055) / 1.055, 2.4) : sr / 12.92;
  sg = sg > 0.04045 ? Math.pow((sg + 0.055) / 1.055, 2.4) : sg / 12.92;
  sb = sb > 0.04045 ? Math.pow((sb + 0.055) / 1.055, 2.4) : sb / 12.92;

  const x = (sr * 0.4124564 + sg * 0.3575761 + sb * 0.1804375) / 0.95047;
  const y = (sr * 0.2126729 + sg * 0.7151522 + sb * 0.0721750) / 1.00000;
  const z = (sr * 0.0193339 + sg * 0.1191920 + sb * 0.9503041) / 1.08883;

  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export const DEFAULT_SETTINGS = {
  mode: 'boards',        // 'boards' (multiplaca 57x57) | 'free' (tamaño libre)
  fitMode: 'contain',    // 'contain' (imagen entera) | 'cover' (llenar placas sin márgenes)
  boardCols: 1,
  boardRows: 1,
  freeWidth: 32,
  preset: 'detailed',    // 'photo' | 'detailed' | 'simple'
  simplifyLevel: 0,      // 0..5 (filtro bilateral)
  sharpen: 1,            // 0..4 (nitidez antes de reducir, clave en fotos 3x3)
  maxColors: 56,         // 56 = paleta completa (sin recorte K-Means)
  dithering: false,
  ditherStrength: 0.55,
  minClusterSize: 1,     // 1 = desactivado (no borra ojos ni brillos de 1 pincho)
  contrast: 6,           // -30..35
  saturation: 10,        // -40..50
  usePersonalStock: false,
  bgTolerance: 22,       // Tolerancia CIELAB varita mágica en imagen original
  bgPoints: []           // [{ xNorm, yNorm }]
};

const listeners = new Set();

export const store = {
  palette: [],
  paletteById: new Map(),
  personalStock: new Set(), // IDs de colores disponibles en casa
  projects: [],
  currentProject: null,

  // Imagen original cargada en memoria para Setup y Calco (Onion-Skin)
  sourceImage: null,        // HTMLImageElement / ImageBitmap
  sourceDataUrl: null,

  // Estado del editor táctil
  editor: {
    tool: 'brush',          // 'brush' | 'eraser' | 'eyedropper' | 'fill'
    activeColorId: 14,      // H18 Negro por defecto
    onionOpacity: 0,        // 0..0.65
    showGrid: true,
    showBoardLines: true
  },

  // Estado de la guía de montaje
  guide: {
    selectedBoard: null,    // null = todo, o { col, row }
    highlightColorId: null
  },

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  notify(topic = 'all') {
    listeners.forEach((fn) => fn(topic, store));
  },

  setPalette(rawList) {
    this.palette = rawList.map((item) => ({
      ...item,
      lab: rgbToLab(item.rgb)
    }));
    this.paletteById = new Map(this.palette.map((c) => [c.id, c]));
    if (this.personalStock.size === 0) {
      this.personalStock = new Set(this.palette.map((c) => c.id));
    }
  },

  getActivePalette() {
    const useStock = this.currentProject?.settings?.usePersonalStock;
    if (!useStock || this.personalStock.size === 0) {
      return this.palette;
    }
    const filtered = this.palette.filter((c) => this.personalStock.has(c.id));
    return filtered.length > 0 ? filtered : this.palette;
  },

  createBlankProject(name = 'Nuevo patrón', sourceDataUrl = null) {
    const now = Date.now();
    return {
      id: `proj_${now}`,
      name,
      createdAt: now,
      updatedAt: now,
      dimensions: { width: BOARD_SIZE, height: BOARD_SIZE },
      boards: { cols: 1, rows: 1 },
      settings: { ...DEFAULT_SETTINGS, bgPoints: [] },
      grid: new Uint8Array(BOARD_SIZE * BOARD_SIZE),
      completedColors: [],
      sourceDataUrl,
      thumbnail: null
    };
  }
};

/**
 * Calcula inventario exacto de cuentas (total o filtrado por un cuadrante 57x57).
 */
export function computeInventory(project, boardFilter = null) {
  if (!project || !project.grid) return { total: 0, items: [] };

  const { width, height } = project.dimensions;
  const grid = project.grid;
  const counts = new Map();

  const xStart = boardFilter ? boardFilter.col * BOARD_SIZE : 0;
  const yStart = boardFilter ? boardFilter.row * BOARD_SIZE : 0;
  const xEnd = boardFilter ? Math.min(width, xStart + BOARD_SIZE) : width;
  const yEnd = boardFilter ? Math.min(height, yStart + BOARD_SIZE) : height;

  let total = 0;
  for (let y = yStart; y < yEnd; y++) {
    const rowOffset = y * width;
    for (let x = xStart; x < xEnd; x++) {
      const id = grid[rowOffset + x];
      if (id === 0) continue;
      total++;
      counts.set(id, (counts.get(id) || 0) + 1);
    }
  }

  const items = Array.from(counts.entries())
    .map(([id, count]) => ({
      color: store.paletteById.get(id),
      id,
      count
    }))
    .filter((entry) => Boolean(entry.color))
    .sort((a, b) => b.count - a.count);

  return { total, items };
}

export function showToast(message, duration = 2400) {
  const root = document.getElementById('toast-container');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, duration);
}

export function setLoading(visible, text = 'Procesando…') {
  const overlay = document.getElementById('loading-overlay');
  const label = document.getElementById('loading-text');
  if (!overlay) return;
  if (label) label.textContent = text;
  overlay.classList.toggle('is-visible', visible);
  overlay.setAttribute('aria-hidden', String(!visible));
}