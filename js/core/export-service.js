import { BOARD_SIZE, computeInventory, store } from './store.js';

/**
 * Genera una miniatura ligera del patrón para las tarjetas del menú.
 */
export function generateProjectThumbnail(project) {
  const { width, height } = project.dimensions;
  const scale = Math.max(2, Math.floor(220 / Math.max(width, height)));
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const id = project.grid[y * width + x];
      if (!id) continue;
      const color = store.paletteById.get(id);
      if (!color) continue;
      ctx.fillStyle = color.hex;
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }

  const url = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return url;
}

/**
 * Exporta el patrón completo en PNG de alta definición con cuadrícula y leyenda de colores.
 */
export function exportPatternPNG(project) {
  const { width, height } = project.dimensions;
  const inventory = computeInventory(project);
  const cell = Math.max(12, Math.min(24, Math.floor(1800 / Math.max(width, height))));
  const pad = 44;

  const colsLegend = 3;
  const legendRows = Math.ceil(inventory.items.length / colsLegend);
  const legendHeight = legendRows * 28 + 64;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(640, width * cell + pad * 2);
  canvas.height = height * cell + pad * 2 + legendHeight;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Título superior
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 18px -apple-system, sans-serif';
  ctx.fillText(
    `${project.name} — ${width}×${height} pinchos (${inventory.total} Hama Mini)`,
    pad,
    28
  );

  const ox = Math.floor((canvas.width - width * cell) / 2);
  const oy = pad;

  // Fondo del lienzo
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(ox, oy, width * cell, height * cell);

  // Cuentas circulares
  const radius = cell * 0.44;
  const hole = cell * 0.14;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const id = project.grid[y * width + x];
      if (!id) continue;
      const color = store.paletteById.get(id);
      if (!color) continue;
      const cx = ox + x * cell + cell / 2;
      const cy = oy + y * cell + cell / 2;

      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = color.hex;
      ctx.fill();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, hole, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
    }
  }

  // Rejilla cada 1, cada 5 y bordes de placa 57x57
  for (let x = 0; x <= width; x++) {
    const px = ox + x * cell;
    const isBoard = x % BOARD_SIZE === 0;
    const isFive = x % 5 === 0;
    ctx.beginPath();
    ctx.moveTo(px, oy);
    ctx.lineTo(px, oy + height * cell);
    ctx.strokeStyle = isBoard ? '#0284c7' : isFive ? '#64748b' : 'rgba(148,163,184,0.35)';
    ctx.lineWidth = isBoard ? 2 : isFive ? 1 : 0.5;
    ctx.stroke();
  }

  for (let y = 0; y <= height; y++) {
    const py = oy + y * cell;
    const isBoard = y % BOARD_SIZE === 0;
    const isFive = y % 5 === 0;
    ctx.beginPath();
    ctx.moveTo(ox, py);
    ctx.lineTo(ox + width * cell, py);
    ctx.strokeStyle = isBoard ? '#0284c7' : isFive ? '#64748b' : 'rgba(148,163,184,0.35)';
    ctx.lineWidth = isBoard ? 2 : isFive ? 1 : 0.5;
    ctx.stroke();
  }

  // Leyenda de inventario
  const ly = oy + height * cell + 34;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 14px -apple-system, sans-serif';
  ctx.fillText('Inventario de colores Hama Mini:', pad, ly);

  const colW = Math.floor((canvas.width - pad * 2) / colsLegend);
  inventory.items.forEach((item, idx) => {
    const col = idx % colsLegend;
    const row = Math.floor(idx / colsLegend);
    const x = pad + col * colW;
    const y = ly + 22 + row * 26;

    ctx.beginPath();
    ctx.arc(x + 8, y - 4, 7, 0, Math.PI * 2);
    ctx.fillStyle = item.color.hex;
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#1e293b';
    ctx.font = '13px -apple-system, sans-serif';
    ctx.fillText(`${item.color.code} ${item.color.name} (${item.count})`, x + 22, y);
  });

  const link = document.createElement('a');
  link.download = `${slugify(project.name)}-hama-mini.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();

  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Abre una vista de impresión/PDF a ESCALA REAL 1:1 (exactamente 150x150 mm por cada placa 57x57)
 * lista para imprimir desde Safari iOS o guardar como PDF en Archivos.
 */
export function exportRealScale1to1Print(project) {
  const { width, height } = project.dimensions;
  const cols = Math.ceil(width / BOARD_SIZE);
  const rows = Math.ceil(height / BOARD_SIZE);
  const pinMm = 150 / BOARD_SIZE; // 2.6315789 mm exactos por pincho

  const pagesHtml = [];

  for (let br = 0; br < rows; br++) {
    for (let bc = 0; bc < cols; bc++) {
      const xStart = bc * BOARD_SIZE;
      const yStart = br * BOARD_SIZE;
      const boardW = Math.min(BOARD_SIZE, width - xStart);
      const boardH = Math.min(BOARD_SIZE, height - yStart);
      const svgW = (boardW * pinMm).toFixed(2);
      const svgH = (boardH * pinMm).toFixed(2);

      const circles = [];
      for (let y = 0; y < boardH; y++) {
        for (let x = 0; x < boardW; x++) {
          const id = project.grid[(yStart + y) * width + (xStart + x)];
          if (!id) continue;
          const color = store.paletteById.get(id);
          if (!color) continue;
          const cx = ((x + 0.5) * pinMm).toFixed(2);
          const cy = ((y + 0.5) * pinMm).toFixed(2);
          circles.push(
            `<circle cx="${cx}" cy="${cy}" r="1.15" fill="${color.hex}" stroke="#334155" stroke-width="0.12"/>` +
            `<circle cx="${cx}" cy="${cy}" r="0.35" fill="#ffffff"/>`
          );
        }
      }

      const gridLines = [];
      for (let x = 0; x <= boardW; x++) {
        const px = (x * pinMm).toFixed(2);
        const bold = x % 5 === 0;
        gridLines.push(
          `<line x1="${px}" y1="0" x2="${px}" y2="${svgH}" stroke="${bold ? '#475569' : '#cbd5e1'}" stroke-width="${bold ? '0.22' : '0.08'}"/>`
        );
      }
      for (let y = 0; y <= boardH; y++) {
        const py = (y * pinMm).toFixed(2);
        const bold = y % 5 === 0;
        gridLines.push(
          `<line x1="0" y1="${py}" x2="${svgW}" y2="${py}" stroke="${bold ? '#475569' : '#cbd5e1'}" stroke-width="${bold ? '0.22' : '0.08'}"/>`
        );
      }

      const label = `Placa ${br + 1}${String.fromCharCode(65 + bc)}`;
      pagesHtml.push(`
        <section class="sheet">
          <div class="sheet-head">
            <strong>${escapeHtml(project.name)} — ${label}</strong>
            <span>Escala real 1:1 (${svgW}×${svgH} mm · ${boardW}×${boardH} pinchos)</span>
          </div>
          <svg width="${svgW}mm" height="${svgH}mm" viewBox="0 0 ${svgW} ${svgH}" xmlns="http://www.w3.org/2000/svg">
            <rect width="${svgW}" height="${svgH}" fill="#ffffff"/>
            ${gridLines.join('')}
            ${circles.join('')}
          </svg>
          <div class="ruler">Regla de comprobación: esta barra debe medir exactamente 50 mm (5 cm) al imprimir al 100%.</div>
          <div class="ruler-bar"></div>
        </section>
      `);
    }
  }

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(project.name)} — Escala 1:1 Hama Mini</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  body { font-family: -apple-system, sans-serif; color: #0f172a; margin: 0; }
  .no-print { padding: 12px 16px; background: #0f172a; color: #fff; display: flex; justify-content: space-between; align-items: center; }
  .no-print button { padding: 8px 14px; border-radius: 8px; border: 0; background: #38bdf8; color: #082f49; font-weight: 700; cursor: pointer; }
  .sheet { page-break-after: always; padding: 10mm 0; display: flex; flex-direction: column; align-items: center; gap: 4mm; }
  .sheet:last-child { page-break-after: auto; }
  .sheet-head { width: 150mm; display: flex; justify-content: space-between; font-size: 11px; }
  .ruler { font-size: 9px; color: #475569; margin-top: 2mm; }
  .ruler-bar { width: 50mm; height: 2.5mm; background: #0f172a; }
  @media print { .no-print { display: none; } .sheet { padding: 0; } }
</style>
</head>
<body>
  <div class="no-print">
    <span>Imprime al <strong>100% (Tamaño real)</strong> para colocar bajo la placa transparente.</span>
    <button onclick="window.print()">Imprimir / Guardar PDF</button>
  </div>
  ${pagesHtml.join('')}
</body>
</html>`;

  const win = window.open('', '_blank');
  if (win) {
    win.document.open();
    win.document.write(html);
    win.document.close();
  } else {
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slugify(project.name)}-escala-1a1.html`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}

function slugify(str) {
  return (str || 'patron')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'patron';
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}