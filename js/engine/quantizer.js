/**
 * Convierte RGB [0..255] a espacio perceptivo CIELAB (D65).
 */
export function rgbToLab(r, g, b) {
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

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const POW25_7 = 6103515625; // 25^7

/**
 * Distancia perceptiva CIEDE2000 entre dos colores CIELAB.
 */
export function ciede2000(lab1, lab2) {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;

  const C1 = Math.sqrt(a1 * a1 + b1 * b1);
  const C2 = Math.sqrt(a2 * a2 + b2 * b2);
  const avgC = (C1 + C2) * 0.5;
  const avgC7 = Math.pow(avgC, 7);
  const G = 0.5 * (1 - Math.sqrt(avgC7 / (avgC7 + POW25_7)));

  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.sqrt(a1p * a1p + b1 * b1);
  const C2p = Math.sqrt(a2p * a2p + b2 * b2);

  let h1p = C1p === 0 ? 0 : Math.atan2(b1, a1p) * RAD2DEG;
  if (h1p < 0) h1p += 360;
  let h2p = C2p === 0 ? 0 : Math.atan2(b2, a2p) * RAD2DEG;
  if (h2p < 0) h2p += 360;

  const dLp = L2 - L1;
  const dCp = C2p - C1p;

  let dhp = 0;
  if (C1p * C2p !== 0) {
    let diff = h2p - h1p;
    if (diff > 180) diff -= 360;
    else if (diff < -180) diff += 360;
    dhp = diff;
  }

  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * 0.5) * DEG2RAD);

  const avgLp = (L1 + L2) * 0.5;
  const avgCp = (C1p + C2p) * 0.5;

  let avgHp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) {
      avgHp = (h1p + h2p) * 0.5;
    } else if (h1p + h2p < 360) {
      avgHp = (h1p + h2p + 360) * 0.5;
    } else {
      avgHp = (h1p + h2p - 360) * 0.5;
    }
  }

  const T =
    1 -
    0.17 * Math.cos((avgHp - 30) * DEG2RAD) +
    0.24 * Math.cos((2 * avgHp) * DEG2RAD) +
    0.32 * Math.cos((3 * avgHp + 6) * DEG2RAD) -
    0.20 * Math.cos((4 * avgHp - 63) * DEG2RAD);

  const dRo = 30 * Math.exp(-Math.pow((avgHp - 275) / 25, 2));
  const avgCp7 = Math.pow(avgCp, 7);
  const RC = 2 * Math.sqrt(avgCp7 / (avgCp7 + POW25_7));

  const L50Sq = (avgLp - 50) * (avgLp - 50);
  const SL = 1 + (0.015 * L50Sq) / Math.sqrt(20 + L50Sq);
  const SC = 1 + 0.045 * avgCp;
  const SH = 1 + 0.015 * avgCp * T;
  const RT = -Math.sin(2 * dRo * DEG2RAD) * RC;

  const termL = dLp / SL;
  const termC = dCp / SC;
  const termH = dHp / SH;

  return Math.sqrt(
    termL * termL + termC * termC + termH * termH + RT * termC * termH
  );
}

/**
 * Encuentra el color Hama Mini perceptivamente más cercano usando CIEDE2000.
 */
export function findClosestHamaColor(lab, palette) {
  let best = palette[0];
  let bestDist = Infinity;

  for (let i = 0; i < palette.length; i++) {
    const candidate = palette[i];
    const dist = ciede2000(lab, candidate.lab);
    if (dist < bestDist) {
      bestDist = dist;
      best = candidate;
    }
  }
  return best;
}

/**
 * Cuantiza un buffer RGBA (width x height) a una matriz Uint8Array de IDs Hama Mini.
 * Los píxeles con alpha < 128 se asignan a 0 (pincho vacío).
 */
export function quantizeToGrid(rgba, width, height, palette, options = {}) {
  const { dithering = false, ditherStrength = 0.45 } = options;
  const grid = new Uint8Array(width * height);

  if (!palette || palette.length === 0) return grid;

  // Copia flotante para difundir error si el dithering está activo
  const work = dithering ? new Float32Array(rgba.length) : null;
  if (work) {
    for (let i = 0; i < rgba.length; i++) work[i] = rgba[i];
  }

  // Caché rápida por clave RGB cuantizada (acelera enormemente zonas planas)
  const colorCache = new Map();

  const matchRgb = (r, g, b) => {
    const cr = Math.max(0, Math.min(255, Math.round(r)));
    const cg = Math.max(0, Math.min(255, Math.round(g)));
    const cb = Math.max(0, Math.min(255, Math.round(b)));
    const key = (cr << 16) | (cg << 8) | cb;
    let found = colorCache.get(key);
    if (!found) {
      found = findClosestHamaColor(rgbToLab(cr, cg, cb), palette);
      colorCache.set(key, found);
    }
    return found;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const p = idx * 4;

      if (rgba[p + 3] < 128) {
        grid[idx] = 0;
        continue;
      }

      const r = work ? work[p] : rgba[p];
      const g = work ? work[p + 1] : rgba[p + 1];
      const b = work ? work[p + 2] : rgba[p + 2];

      const chosen = matchRgb(r, g, b);
      grid[idx] = chosen.id;

      if (work && ditherStrength > 0) {
        const errR = (r - chosen.rgb[0]) * ditherStrength;
        const errG = (g - chosen.rgb[1]) * ditherStrength;
        const errB = (b - chosen.rgb[2]) * ditherStrength;

        diffuse(work, rgba, width, height, x + 1, y, errR, errG, errB, 7 / 16);
        diffuse(work, rgba, width, height, x - 1, y + 1, errR, errG, errB, 3 / 16);
        diffuse(work, rgba, width, height, x, y + 1, errR, errG, errB, 5 / 16);
        diffuse(work, rgba, width, height, x + 1, y + 1, errR, errG, errB, 1 / 16);
      }
    }
  }

  return grid;
}

function diffuse(work, origRgba, w, h, x, y, errR, errG, errB, factor) {
  if (x < 0 || x >= w || y < 0 || y >= h) return;
  const p = (y * w + x) * 4;
  // Nunca difundir error hacia pinchos transparentes
  if (origRgba[p + 3] < 128) return;
  work[p] = clamp255(work[p] + errR * factor);
  work[p + 1] = clamp255(work[p + 1] + errG * factor);
  work[p + 2] = clamp255(work[p + 2] + errB * factor);
}

function clamp255(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}