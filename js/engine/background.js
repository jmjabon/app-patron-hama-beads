import { rgbToLab } from './quantizer.js';

/**
 * Elimina regiones contiguas desde cada punto semilla { xNorm, yNorm }
 * comparando la distancia euclidiana en CIELAB frente a `tolerance` (0..60).
 */
export function applyMagicWand(rgba, width, height, bgPoints = [], tolerance = 22) {
  if (!bgPoints || bgPoints.length === 0) return rgba;

  const out = new Uint8ClampedArray(rgba);
  const visited = new Uint8Array(width * height);
  const tolSq = tolerance * tolerance;

  const queueX = new Int32Array(width * height);
  const queueY = new Int32Array(width * height);

  for (let i = 0; i < bgPoints.length; i++) {
    const pt = bgPoints[i];
    const startX = Math.max(0, Math.min(width - 1, Math.floor(pt.xNorm * width)));
    const startY = Math.max(0, Math.min(height - 1, Math.floor(pt.yNorm * height)));
    const startIdx = startY * width + startX;

    if (visited[startIdx]) continue;
    const sp = startIdx * 4;
    if (out[sp + 3] < 128) continue;

    const seedLab = rgbToLab(out[sp], out[sp + 1], out[sp + 2]);

    let head = 0;
    let tail = 0;
    queueX[tail] = startX;
    queueY[tail] = startY;
    tail++;
    visited[startIdx] = 1;

    while (head < tail) {
      const cx = queueX[head];
      const cy = queueY[head];
      head++;

      const idx = cy * width + cx;
      const p = idx * 4;
      out[p + 3] = 0; // Pincho vacío

      const neighbors = [
        [cx + 1, cy],
        [cx - 1, cy],
        [cx, cy + 1],
        [cx, cy - 1]
      ];

      for (let n = 0; n < 4; n++) {
        const nx = neighbors[n][0];
        const ny = neighbors[n][1];
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;

        const nIdx = ny * width + nx;
        if (visited[nIdx]) continue;

        const np = nIdx * 4;
        if (out[np + 3] < 128) {
          visited[nIdx] = 1;
          continue;
        }

        const nLab = rgbToLab(out[np], out[np + 1], out[np + 2]);
        const dL = nLab[0] - seedLab[0];
        const da = nLab[1] - seedLab[1];
        const db = nLab[2] - seedLab[2];
        const distSq = dL * dL + da * da + db * db;

        if (distSq <= tolSq) {
          visited[nIdx] = 1;
          queueX[tail] = nx;
          queueY[tail] = ny;
          tail++;
        }
      }
    }
  }

  return out;
}