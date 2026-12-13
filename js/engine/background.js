import { rgbToLab } from './quantizer.js';

/**
 * Elimina el fondo directamente sobre la imagen en alta resolución (antes de convertir a Hama)
 * usando inundación BFS en CIELAB + limpieza de halo en el borde.
 */
export function applyMagicWand(rgba, width, height, bgPoints = [], tolerance = 22) {
  if (!bgPoints || bgPoints.length === 0) return rgba;

  const out = new Uint8ClampedArray(rgba);
  const visited = new Uint8Array(width * height);
  const removed = new Uint8Array(width * height);
  const tolSq = tolerance * tolerance;
  const haloTolSq = (tolerance * 1.45) * (tolerance * 1.45);

  const queueX = new Int32Array(width * height);
  const queueY = new Int32Array(width * height);
  const seedLabs = [];

  for (let i = 0; i < bgPoints.length; i++) {
    const pt = bgPoints[i];
    const startX = Math.max(0, Math.min(width - 1, Math.floor(pt.xNorm * width)));
    const startY = Math.max(0, Math.min(height - 1, Math.floor(pt.yNorm * height)));
    const startIdx = startY * width + startX;

    if (visited[startIdx]) continue;
    const sp = startIdx * 4;
    if (out[sp + 3] < 128) continue;

    const seedLab = rgbToLab(out[sp], out[sp + 1], out[sp + 2]);
    seedLabs.push(seedLab);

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
      out[p + 3] = 0;
      removed[idx] = 1;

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

        if (dL * dL + da * da + db * db <= tolSq) {
          visited[nIdx] = 1;
          queueX[tail] = nx;
          queueY[tail] = ny;
          tail++;
        }
      }
    }
  }

  // Limpieza de halo de 1 px (píxeles suavizados/antialias pegados al fondo borrado)
  if (seedLabs.length > 0) {
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (removed[idx] || out[idx * 4 + 3] < 128) continue;

        if (
          removed[idx - 1] ||
          removed[idx + 1] ||
          removed[idx - width] ||
          removed[idx + width]
        ) {
          const p = idx * 4;
          const lab = rgbToLab(out[p], out[p + 1], out[p + 2]);
          for (let s = 0; s < seedLabs.length; s++) {
            const sl = seedLabs[s];
            const dL = lab[0] - sl[0];
            const da = lab[1] - sl[1];
            const db = lab[2] - sl[2];
            if (dL * dL + da * da + db * db <= haloTolSq) {
              out[p + 3] = 0;
              break;
            }
          }
        }
      }
    }
  }

  return out;
}