/**
 * Pinta un único pincho. Devuelve true si modificó el valor.
 */
export function setCell(project, x, y, colorId) {
  const { width, height } = project.dimensions;
  if (x < 0 || x >= width || y < 0 || y >= height) return false;
  const idx = y * width + x;
  if (project.grid[idx] === colorId) return false;
  project.grid[idx] = colorId;
  return true;
}

/**
 * Traza una línea continua de pinchos entre (x0, y0) y (x1, y1) con Bresenham
 * para que los trazos rápidos con el dedo no dejen pinchos sin pintar.
 */
export function paintLine(project, x0, y0, x1, y1, colorId) {
  let changed = false;
  let dx = Math.abs(x1 - x0);
  let dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  let cx = x0;
  let cy = y0;

  while (true) {
    if (setCell(project, cx, cy, colorId)) changed = true;
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
  return changed;
}

/**
 * Cuentagotas: devuelve el ID de color Hama del pincho tocado (0 si está vacío).
 */
export function pickColor(project, x, y) {
  const { width, height } = project.dimensions;
  if (x < 0 || x >= width || y < 0 || y >= height) return 0;
  return project.grid[y * width + x];
}

/**
 * Cubo de relleno (Flood-fill iterativo 4-conexo sin recursión para evitar stack overflow).
 */
export function floodFill(project, startX, startY, newColorId) {
  const { width, height } = project.dimensions;
  if (startX < 0 || startX >= width || startY < 0 || startY >= height) return false;

  const grid = project.grid;
  const startIdx = startY * width + startX;
  const targetColor = grid[startIdx];
  if (targetColor === newColorId) return false;

  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  queue[tail++] = startIdx;
  grid[startIdx] = newColorId;

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0 && grid[idx - 1] === targetColor) {
      grid[idx - 1] = newColorId;
      queue[tail++] = idx - 1;
    }
    if (x + 1 < width && grid[idx + 1] === targetColor) {
      grid[idx + 1] = newColorId;
      queue[tail++] = idx + 1;
    }
    if (y > 0 && grid[idx - width] === targetColor) {
      grid[idx - width] = newColorId;
      queue[tail++] = idx - width;
    }
    if (y + 1 < height && grid[idx + width] === targetColor) {
      grid[idx + width] = newColorId;
      queue[tail++] = idx + width;
    }
  }

  return true;
}