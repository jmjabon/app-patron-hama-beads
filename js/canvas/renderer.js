import { BOARD_SIZE, store } from '../core/store.js';

/**
 * Renderiza el patrón Hama Mini sobre el canvas aplicando viewport culling
 * (solo recorre las filas y columnas realmente visibles en pantalla).
 */
export function renderPatternCanvas(canvas, viewport, project, options = {}) {
  if (!canvas || !viewport || !project || !project.grid) return;

  const ctx = canvas.getContext('2d');
  const dpr = viewport.dpr || 1;
  const cssW = viewport.cssWidth || canvas.clientWidth;
  const cssH = viewport.cssHeight || canvas.clientHeight;
  if (!cssW || !cssH) return;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 1. Fondo general
  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, cssW, cssH);

  const { width, height } = project.dimensions;
  const { scale, offsetX, offsetY } = viewport;
  const {
    showGrid = true,
    showBoardLines = true,
    onionImage = null,
    onionOpacity = 0,
    highlightColorId = null,
    selectedBoard = null,
    showCoordinates = false
  } = options;

  // 2. Superficie base de las placas (fondo tablero transparente)
  const boardPxW = width * scale;
  const boardPxH = height * scale;
  ctx.fillStyle = '#141e33';
  ctx.fillRect(offsetX, offsetY, boardPxW, boardPxH);

// 3. Capa de calco (Onion-Skin) respetando el modo contain/cover del proyecto
  if (onionImage && onionOpacity > 0) {
    const imgW = onionImage.naturalWidth || onionImage.width;
    const imgH = onionImage.naturalHeight || onionImage.height;
    if (imgW && imgH) {
      const fitMode = options.fitMode || project.settings?.fitMode || 'contain';
      const fitScale =
        fitMode === 'cover'
          ? Math.max(boardPxW / imgW, boardPxH / imgH)
          : Math.min(boardPxW / imgW, boardPxH / imgH);
      const dw = imgW * fitScale;
      const dh = imgH * fitScale;
      const dx = offsetX + (boardPxW - dw) * 0.5;
      const dy = offsetY + (boardPxH - dh) * 0.5;

      ctx.save();
      ctx.beginPath();
      ctx.rect(offsetX, offsetY, boardPxW, boardPxH);
      ctx.clip();
      ctx.globalAlpha = onionOpacity;
      ctx.drawImage(onionImage, dx, dy, dw, dh);
      ctx.restore();
    }
  }}

  // 4. Cálculo del rango visible (Viewport Culling)
  const minX = Math.max(0, Math.floor(-offsetX / scale));
  const maxX = Math.min(width - 1, Math.ceil((cssW - offsetX) / scale));
  const minY = Math.max(0, Math.floor(-offsetY / scale));
  const maxY = Math.min(height - 1, Math.ceil((cssH - offsetY) / scale));

  const grid = project.grid;
  const drawCircles = scale >= 7;
  const drawHoles = scale >= 11;
  const radius = scale * 0.44;
  const holeRadius = scale * 0.14;
  const pegRadius = Math.max(0.8, scale * 0.08);

  // 5. Dibujo de cuentas y pinchos vacíos
  for (let y = minY; y <= maxY; y++) {
    const rowOffset = y * width;
    const py = offsetY + y * scale;
    const cy = py + scale * 0.5;

    for (let x = minX; x <= maxX; x++) {
      const id = grid[rowOffset + x];
      const px = offsetX + x * scale;
      const cx = px + scale * 0.5;

      // Pincho vacío (sin cuenta)
      if (id === 0) {
        if (scale >= 8) {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
          ctx.beginPath();
          ctx.arc(cx, cy, pegRadius, 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }

      const color = store.paletteById.get(id);
      if (!color) continue;

      const isDimmed = highlightColorId !== null && id !== highlightColorId;
      ctx.globalAlpha = isDimmed ? 0.14 : 1;

      if (drawCircles) {
        ctx.fillStyle = color.hex;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();

        // Anillo de destaque cuando el color está seleccionado en la Guía
        if (highlightColorId !== null && id === highlightColorId) {
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = Math.max(1.2, scale * 0.09);
          ctx.stroke();
        } else if (scale >= 14) {
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }

        if (drawHoles) {
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(cx, cy, holeRadius, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        // A zoom muy lejano, bloques cuadrados para máxima velocidad
        ctx.fillStyle = color.hex;
        ctx.fillRect(px, py, scale + 0.4, scale + 0.4);
      }
    }
  }

  ctx.globalAlpha = 1;

  // 6. Rejilla fina (1 pincho) y guías cada 5 pinchos
  if (showGrid && scale >= 6) {
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 0.6;
    for (let x = minX; x <= maxX + 1; x++) {
      if (x % 5 === 0) continue;
      const px = offsetX + x * scale;
      ctx.moveTo(px, offsetY + minY * scale);
      ctx.lineTo(px, offsetY + (maxY + 1) * scale);
    }
    for (let y = minY; y <= maxY + 1; y++) {
      if (y % 5 === 0) continue;
      const py = offsetY + y * scale;
      ctx.moveTo(offsetX + minX * scale, py);
      ctx.lineTo(offsetX + (maxX + 1) * scale, py);
    }
    ctx.stroke();

    // Líneas guía cada 5 pinchos
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.36)';
    ctx.lineWidth = 1;
    for (let x = minX; x <= maxX + 1; x++) {
      if (x % 5 !== 0 || x % BOARD_SIZE === 0) continue;
      const px = offsetX + x * scale;
      ctx.moveTo(px, offsetY + minY * scale);
      ctx.lineTo(px, offsetY + (maxY + 1) * scale);
    }
    for (let y = minY; y <= maxY + 1; y++) {
      if (y % 5 !== 0 || y % BOARD_SIZE === 0) continue;
      const py = offsetY + y * scale;
      ctx.moveTo(offsetX + minX * scale, py);
      ctx.lineTo(offsetX + (maxX + 1) * scale, py);
    }
    ctx.stroke();
  }

  // 7. Divisiones exactas de placas 57x57 (Multiplaca)
  if (showBoardLines) {
    const boardCols = Math.ceil(width / BOARD_SIZE);
    const boardRows = Math.ceil(height / BOARD_SIZE);

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.strokeRect(offsetX, offsetY, boardPxW, boardPxH);

    if (boardCols > 1 || boardRows > 1) {
      ctx.beginPath();
      for (let c = 1; c < boardCols; c++) {
        const px = offsetX + c * BOARD_SIZE * scale;
        ctx.moveTo(px, offsetY);
        ctx.lineTo(px, offsetY + boardPxH);
      }
      for (let r = 1; r < boardRows; r++) {
        const py = offsetY + r * BOARD_SIZE * scale;
        ctx.moveTo(offsetX, py);
        ctx.lineTo(offsetX + boardPxW, py);
      }
      ctx.stroke();

      // Etiquetas discretas en cada esquina de placa (1A, 1B, 2A...)
      ctx.font = 'bold 11px -apple-system, sans-serif';
      for (let r = 0; r < boardRows; r++) {
        for (let c = 0; c < boardCols; c++) {
          const label = `${r + 1}${String.fromCharCode(65 + c)}`;
          const lx = offsetX + c * BOARD_SIZE * scale + 6;
          const ly = offsetY + r * BOARD_SIZE * scale + 16;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
          ctx.fillRect(lx - 4, ly - 12, 24, 16);
          ctx.fillStyle = '#38bdf8';
          ctx.fillText(label, lx, ly);
        }
      }
    }

    // Si hay un cuadrante seleccionado en Guía, atenuar el resto de placas
    if (selectedBoard) {
      const bx = offsetX + selectedBoard.col * BOARD_SIZE * scale;
      const by = offsetY + selectedBoard.row * BOARD_SIZE * scale;
      const bw = Math.min(BOARD_SIZE, width - selectedBoard.col * BOARD_SIZE) * scale;
      const bh = Math.min(BOARD_SIZE, height - selectedBoard.row * BOARD_SIZE) * scale;

      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 3;
      ctx.strokeRect(bx, by, bw, bh);
    }
  }

  // 8. Coordenadas numéricas cada 5 pinchos cuando el zoom es cómodo (Guía)
  if (showCoordinates && scale >= 12) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 10px ui-monospace, monospace';
    ctx.textAlign = 'center';

    for (let x = minX; x <= maxX; x++) {
      if ((x + 1) % 5 !== 0 && x !== 0) continue;
      const localX = (x % BOARD_SIZE) + 1;
      const cx = offsetX + x * scale + scale * 0.5;
      const topY = Math.max(12, offsetY - 6);
      ctx.fillText(String(localX), cx, topY);
    }

    ctx.textAlign = 'right';
    for (let y = minY; y <= maxY; y++) {
      if ((y + 1) % 5 !== 0 && y !== 0) continue;
      const localY = (y % BOARD_SIZE) + 1;
      const cy = offsetY + y * scale + scale * 0.5 + 3;
      const leftX = Math.max(20, offsetX - 6);
      ctx.fillText(String(localY), leftX, cy);
    }
  }

  ctx.restore();
}