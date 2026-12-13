import { rgbToLab, findClosestHamaColor } from './quantizer.js';

/**
 * Ajusta contraste (-40..40) y saturación (-50..50) antes de cuantizar.
 */
export function adjustContrastSaturation(rgba, contrast = 0, saturation = 0) {
  if (contrast === 0 && saturation === 0) return rgba;

  const out = new Uint8ClampedArray(rgba.length);
  const cFactor = (259 * (contrast * 2.55 + 255)) / (255 * (259 - contrast * 2.55));
  const sFactor = 1 + saturation / 100;

  for (let i = 0; i < rgba.length; i += 4) {
    let r = rgba[i];
    let g = rgba[i + 1];
    let b = rgba[i + 2];
    const a = rgba[i + 3];

    if (a < 128) {
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = a;
      continue;
    }

    if (contrast !== 0) {
      r = cFactor * (r - 128) + 128;
      g = cFactor * (g - 128) + 128;
      b = cFactor * (b - 128) + 128;
    }

    if (saturation !== 0) {
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      r = luma + (r - luma) * sFactor;
      g = luma + (g - luma) * sFactor;
      b = luma + (b - luma) * sFactor;
    }

    out[i] = clamp255(r);
    out[i + 1] = clamp255(g);
    out[i + 2] = clamp255(b);
    out[i + 3] = a;
  }

  return out;
}

/**
 * Filtro Bilateral ligero: suaviza sombras y texturas internas sin emborronar bordes.
 * level: 1..5
 */
export function bilateralFilter(rgba, width, height, level = 0) {
  if (level <= 0) return rgba;

  const radius = level <= 2 ? 1 : level <= 4 ? 2 : 3;
  const sigmaSpace = radius * 1.25;
  const sigmaColor = 18 + level * 11;
  const twoSigmaSpaceSq = 2 * sigmaSpace * sigmaSpace;
  const twoSigmaColorSq = 2 * sigmaColor * sigmaColor;

  // Precalcular pesos espaciales
  const size = radius * 2 + 1;
  const spatialKernel = new Float32Array(size * size);
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const distSq = dx * dx + dy * dy;
      spatialKernel[(dy + radius) * size + (dx + radius)] = Math.exp(-distSq / twoSigmaSpaceSq);
    }
  }

  const out = new Uint8ClampedArray(rgba.length);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const centerP = (y * width + x) * 4;
      const ca = rgba[centerP + 3];
      if (ca < 128) {
        out[centerP + 3] = 0;
        continue;
      }

      const cr = rgba[centerP];
      const cg = rgba[centerP + 1];
      const cb = rgba[centerP + 2];

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumW = 0;

      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        const kRow = (dy + radius) * size;

        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;

          const np = (ny * width + nx) * 4;
          if (rgba[np + 3] < 128) continue;

          const dr = rgba[np] - cr;
          const dg = rgba[np + 1] - cg;
          const db = rgba[np + 2] - cb;
          const colorDistSq = dr * dr + dg * dg + db * db;

          const w = spatialKernel[kRow + (dx + radius)] * Math.exp(-colorDistSq / twoSigmaColorSq);
          sumR += rgba[np] * w;
          sumG += rgba[np + 1] * w;
          sumB += rgba[np + 2] * w;
          sumW += w;
        }
      }

      if (sumW > 0) {
        out[centerP] = clamp255(sumR / sumW);
        out[centerP + 1] = clamp255(sumG / sumW);
        out[centerP + 2] = clamp255(sumB / sumW);
      } else {
        out[centerP] = cr;
        out[centerP + 1] = cg;
        out[centerP + 2] = cb;
      }
      out[centerP + 3] = ca;
    }
  }

  return out;
}

/**
 * Escalado por promedio de área (box sampling) para reducir a los pinchos exactos.
 * Mantiene los bordes limpios y descarta píxeles mayoritariamente transparentes.
 */
export function downscaleArea(rgba, srcW, srcH, dstW, dstH) {
  if (srcW === dstW && srcH === dstH) return rgba;

  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;

  for (let dy = 0; dy < dstH; dy++) {
    const y0 = Math.floor(dy * scaleY);
    const y1 = Math.max(y0 + 1, Math.min(srcH, Math.ceil((dy + 1) * scaleY)));

    for (let dx = 0; dx < dstW; dx++) {
      const x0 = Math.floor(dx * scaleX);
      const x1 = Math.max(x0 + 1, Math.min(srcW, Math.ceil((dx + 1) * scaleX)));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let opaqueCount = 0;
      let totalCount = 0;

      for (let sy = y0; sy < y1; sy++) {
        const row = sy * srcW;
        for (let sx = x0; sx < x1; sx++) {
          const p = (row + sx) * 4;
          totalCount++;
          if (rgba[p + 3] >= 128) {
            sumR += rgba[p];
            sumG += rgba[p + 1];
            sumB += rgba[p + 2];
            opaqueCount++;
          }
        }
      }

      const dp = (dy * dstW + dx) * 4;
      if (opaqueCount === 0 || opaqueCount < totalCount * 0.45) {
        out[dp + 3] = 0;
      } else {
        out[dp] = Math.round(sumR / opaqueCount);
        out[dp + 1] = Math.round(sumG / opaqueCount);
        out[dp + 2] = Math.round(sumB / opaqueCount);
        out[dp + 3] = 255;
      }
    }
  }

  return out;
}

/**
 * Reduce la paleta activa a un máximo de `maxColors` usando K-Means++ en espacio CIELAB
 * sobre los píxeles visibles de la imagen, mapeando los centroides a colores reales Hama Mini.
 */
export function selectBestSubPalette(rgba, width, height, fullPalette, maxColors) {
  if (!maxColors || maxColors >= fullPalette.length) return fullPalette;

  const samples = [];
  const totalPixels = width * height;
  const step = Math.max(1, Math.floor(totalPixels / 1400));

  for (let i = 0; i < totalPixels; i += step) {
    const p = i * 4;
    if (rgba[p + 3] < 128) continue;
    samples.push(rgbToLab(rgba[p], rgba[p + 1], rgba[p + 2]));
  }

  if (samples.length <= maxColors) {
    return mapLabsToUniquePalette(samples, fullPalette);
  }

  const k = Math.min(maxColors, fullPalette.length);

  // Inicialización determinista estilo K-Means++ (punto más lejano)
  const centroids = [samples[0].slice()];
  while (centroids.length < k) {
    let farthestIdx = 0;
    let maxMinDist = -1;

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      let minDist = Infinity;
      for (let c = 0; c < centroids.length; c++) {
        const d = labDistSq(s, centroids[c]);
        if (d < minDist) minDist = d;
      }
      if (minDist > maxMinDist) {
        maxMinDist = minDist;
        farthestIdx = i;
      }
    }
    centroids.push(samples[farthestIdx].slice());
  }

  // 8 iteraciones de Lloyd (converge rápido en CIELAB)
  const sums = Array.from({ length: k }, () => [0, 0, 0, 0]);
  for (let iter = 0; iter < 8; iter++) {
    for (let c = 0; c < k; c++) {
      sums[c][0] = 0;
      sums[c][1] = 0;
      sums[c][2] = 0;
      sums[c][3] = 0;
    }

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      let bestC = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const d = labDistSq(s, centroids[c]);
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      sums[bestC][0] += s[0];
      sums[bestC][1] += s[1];
      sums[bestC][2] += s[2];
      sums[bestC][3] += 1;
    }

    for (let c = 0; c < k; c++) {
      const count = sums[c][3];
      if (count > 0) {
        centroids[c][0] = sums[c][0] / count;
        centroids[c][1] = sums[c][1] / count;
        centroids[c][2] = sums[c][2] / count;
      }
    }
  }

  return mapLabsToUniquePalette(centroids, fullPalette);
}

function mapLabsToUniquePalette(labs, fullPalette) {
  const chosenMap = new Map();
  for (let i = 0; i < labs.length; i++) {
    const match = findClosestHamaColor(labs[i], fullPalette);
    if (match) chosenMap.set(match.id, match);
  }
  const result = Array.from(chosenMap.values());
  return result.length > 0 ? result : fullPalette;
}

/**
 * Elimina "confeti": fusiona grupos conexos de menos de `minClusterSize` cuentas
 * con el color vecino opaco más frecuente.
 */
export function cleanIsolatedBeads(grid, width, height, minClusterSize = 2) {
  if (minClusterSize <= 1) return grid;

  const out = grid.slice();
  const total = width * height;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);

  for (let start = 0; start < total; start++) {
    const colorId = out[start];
    if (colorId === 0 || visited[start]) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;

    const cluster = [];
    const neighborCounts = new Map();

    while (head < tail) {
      const idx = queue[head++];
      cluster.push(idx);

      const x = idx % width;
      const y = (idx - x) / width;

      const dirs = [
        x > 0 ? idx - 1 : -1,
        x + 1 < width ? idx + 1 : -1,
        y > 0 ? idx - width : -1,
        y + 1 < height ? idx + width : -1
      ];

      for (let d = 0; d < 4; d++) {
        const nIdx = dirs[d];
        if (nIdx === -1) continue;
        const nColor = out[nIdx];
        if (nColor === colorId) {
          if (!visited[nIdx]) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        } else if (nColor !== 0) {
          neighborCounts.set(nColor, (neighborCounts.get(nColor) || 0) + 1);
        }
      }
    }

    if (cluster.length < minClusterSize && neighborCounts.size > 0) {
      let bestColor = colorId;
      let bestCount = -1;
      neighborCounts.forEach((count, nColor) => {
        if (count > bestCount) {
          bestCount = count;
          bestColor = nColor;
        }
      });

      for (let i = 0; i < cluster.length; i++) {
        out[cluster[i]] = bestColor;
      }
    }
  }

  return out;
}

function labDistSq(a, b) {
  const d0 = a[0] - b[0];
  const d1 = a[1] - b[1];
  const d2 = a[2] - b[2];
  return d0 * d0 + d1 * d1 + d2 * d2;
}

function clamp255(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Filtro de enfoque (Sharpen 3x3) antes de reducir a pinchos.
 * Realza ojos, rasgos y contornos en fotos multiplaca sin crear halos en bordes transparentes.
 */
export function sharpenImage(rgba, width, height, level = 0) {
  if (level <= 0) return rgba;

  const out = new Uint8ClampedArray(rgba);
  const k = level * 0.22; // Fuerza controlada (0.22 .. 0.88)

  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      const p = idx * 4;
      if (rgba[p + 3] < 128) continue;

      const pL = (idx - 1) * 4;
      const pR = (idx + 1) * 4;
      const pT = (idx - width) * 4;
      const pB = (idx + width) * 4;

      // No enfocar contra píxeles transparentes para evitar bordes oscuros
      if (
        rgba[pL + 3] < 128 ||
        rgba[pR + 3] < 128 ||
        rgba[pT + 3] < 128 ||
        rgba[pB + 3] < 128
      ) {
        continue;
      }

      for (let c = 0; c < 3; c++) {
        const val =
          rgba[p + c] * (1 + 4 * k) -
          k * (rgba[pL + c] + rgba[pR + c] + rgba[pT + c] + rgba[pB + c]);
        out[p + c] = clamp255(val);
      }
    }
  }

  return out;
}