import { BOARD_SIZE, store, computeInventory, showToast } from '../core/store.js';
import { saveProject } from '../core/storage-idb.js';
import { exportPatternPNG, exportRealScale1to1Print } from '../core/export-service.js';
import { CanvasViewport } from '../canvas/viewport.js';
import { renderPatternCanvas } from '../canvas/renderer.js';
import { navigateTo } from './router.js';

let container = null;
let canvas = null;
let viewport = null;
let wakeLock = null;

export function initGuideScreen() {
  container = document.getElementById('screen-guide');
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && container?.classList.contains('is-active')) {
      requestWakeLock();
    }
  });
}

export function onGuideEnter() {
  if (!store.currentProject) {
    navigateTo('menu');
    return;
  }

  store.guide.selectedBoard = null;
  store.guide.highlightColorId = null;
  renderLayout();
  initCanvas();
  renderPanel();
  requestWakeLock();
}

export function onGuideLeave() {
  releaseWakeLock();
  viewport?.destroy();
  viewport = null;
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
    }
  } catch {
    // Silencioso si el sistema bloquea Wake Lock (modo bajo consumo)
  }
}

async function releaseWakeLock() {
  try {
    if (wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    wakeLock = null;
  }
}

function renderLayout() {
  const project = store.currentProject;
  container.innerHTML = `
    <header class="topbar">
      <div class="topbar-group">
        <button class="btn btn-ghost" id="guide-back">← Editar</button>
        <h2 class="topbar-title">${escapeHtml(project.name)}</h2>
      </div>
      <div class="topbar-group">
        <button class="btn" id="guide-png" style="min-height:34px; padding:4px 10px; font-size:12px;">PNG</button>
        <button class="btn btn-primary" id="guide-pdf" style="min-height:34px; padding:4px 10px; font-size:12px;">PDF 1:1</button>
      </div>
    </header>

    <div class="workspace">
      <div class="canvas-stage">
        <canvas id="guide-canvas"></canvas>
        <div class="canvas-hud">
          <div class="pill-badge" id="guide-hud-info">Toca un color para resaltarlo</div>
          <button class="pill-badge" id="guide-reset-view">Ver todo</button>
        </div>
      </div>

      <aside class="control-panel">
        <div class="panel-scroll" id="guide-panel-body"></div>
      </aside>
    </div>
  `;

  container.querySelector('#guide-back').onclick = () => navigateTo('editor');
  container.querySelector('#guide-png').onclick = () => {
    exportPatternPNG(project);
    showToast('Imagen PNG descargada.');
  };
  container.querySelector('#guide-pdf').onclick = () => {
    exportRealScale1to1Print(project);
  };
  container.querySelector('#guide-reset-view').onclick = () => {
    store.guide.selectedBoard = null;
    store.guide.highlightColorId = null;
    viewport?.fitToGrid();
    renderPanel();
    drawGuide();
  };
}

function initCanvas() {
  const project = store.currentProject;
  canvas = container.querySelector('#guide-canvas');
  viewport = new CanvasViewport(canvas, {
    interactionMode: 'view',
    onRender: drawGuide,
    onTap: (cell) => {
      if (!cell.inBounds) return;
      const id = project.grid[cell.y * project.dimensions.width + cell.x];
      if (!id) {
        store.guide.highlightColorId = null;
      } else {
        store.guide.highlightColorId = store.guide.highlightColorId === id ? null : id;
      }
      renderPanel();
      drawGuide();
    }
  });
  viewport.setGridSize(project.dimensions.width, project.dimensions.height);
  viewport.fitToGrid();
}

function drawGuide() {
  if (!canvas || !viewport || !store.currentProject) return;
  renderPatternCanvas(canvas, viewport, store.currentProject, {
    showGrid: true,
    showBoardLines: true,
    showCoordinates: true,
    highlightColorId: store.guide.highlightColorId,
    selectedBoard: store.guide.selectedBoard
  });

  const hud = container.querySelector('#guide-hud-info');
  if (hud) {
    const hi = store.guide.highlightColorId;
    if (hi) {
      const c = store.paletteById.get(hi);
      hud.innerHTML = `<span style="width:10px; height:10px; border-radius:50%; background:${c.hex};"></span>
                       <span>Resaltando ${c.code} ${c.name}</span>`;
    } else if (store.guide.selectedBoard) {
      const { col, row } = store.guide.selectedBoard;
      hud.textContent = `Placa ${row + 1}${String.fromCharCode(65 + col)} (57×57)`;
    } else {
      hud.textContent = 'Toca un color para resaltarlo';
    }
  }
}

function renderPanel() {
  const host = container.querySelector('#guide-panel-body');
  const project = store.currentProject;
  if (!host || !project) return;

  const cols = Math.ceil(project.dimensions.width / BOARD_SIZE);
  const rows = Math.ceil(project.dimensions.height / BOARD_SIZE);
  const isMulti = cols > 1 || rows > 1;
  const selected = store.guide.selectedBoard;
  const inv = computeInventory(project, selected);
  const completed = new Set(project.completedColors || []);

  let boardsHtml = '';
  if (isMulti) {
    const tiles = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const isActive = selected && selected.col === c && selected.row === r;
        const label = `Placa ${r + 1}${String.fromCharCode(65 + c)}`;
        tiles.push(
          `<button class="board-tile ${isActive ? 'is-active' : ''}" data-bcol="${c}" data-brow="${r}">${label}</button>`
        );
      }
    }
    boardsHtml = `
      <div class="field">
        <div class="field-row">
          <span class="field-label">Cuadrantes (${cols}×${rows} placas)</span>
          ${selected ? `<button class="btn btn-ghost" style="font-size:12px; padding:2px 6px; min-height:24px;" id="guide-all-boards">Ver todas</button>` : ''}
        </div>
        <div class="board-grid-selector" style="grid-template-columns:repeat(${cols}, 1fr);">
          ${tiles.join('')}
        </div>
      </div>
    `;
  }

  host.innerHTML = `
    ${boardsHtml}

    <div class="field">
      <div class="field-row">
        <span class="field-label">Inventario ${selected ? '(placa actual)' : '(total)'}</span>
        <span class="field-value">${inv.total} cuentas · ${inv.items.length} colores</span>
      </div>

      <div class="inventory-list">
        ${inv.items
          .map((item) => {
            const isHi = store.guide.highlightColorId === item.id;
            const isDone = completed.has(item.color.code);
            return `
            <div class="inventory-item ${isHi ? 'is-highlighted' : ''} ${isDone ? 'is-done' : ''}" data-inv-id="${item.id}">
              <span class="swatch" style="width:26px; height:26px; min-width:26px; background:${item.color.hex};"></span>
              <div class="inventory-info">
                <span class="inventory-code">${item.color.code} · ${item.color.name}</span>
                <span class="inventory-count">${item.count} cuentas</span>
              </div>
              <input type="checkbox" data-done-code="${item.color.code}" ${isDone ? 'checked' : ''}
                style="width:20px; height:20px; accent-color:var(--success);">
            </div>`;
          })
          .join('')}
      </div>
    </div>
  `;

  host.querySelector('#guide-all-boards')?.addEventListener('click', () => {
    store.guide.selectedBoard = null;
    viewport?.fitToGrid();
    renderPanel();
    drawGuide();
  });

  host.querySelectorAll('[data-bcol]').forEach((btn) => {
    btn.onclick = () => {
      const col = Number(btn.dataset.bcol);
      const row = Number(btn.dataset.brow);
      store.guide.selectedBoard = { col, row };
      viewport?.fitToBoard(col, row);
      renderPanel();
      drawGuide();
    };
  });

  host.querySelectorAll('[data-inv-id]').forEach((row) => {
    row.onclick = (e) => {
      if (e.target.tagName === 'INPUT') return;
      const id = Number(row.dataset.invId);
      store.guide.highlightColorId = store.guide.highlightColorId === id ? null : id;
      renderPanel();
      drawGuide();
    };
  });

  host.querySelectorAll('[data-done-code]').forEach((chk) => {
    chk.onchange = async () => {
      const code = chk.dataset.doneCode;
      const set = new Set(project.completedColors || []);
      if (chk.checked) set.add(code);
      else set.delete(code);
      project.completedColors = Array.from(set);
      await saveProject(project);
      renderPanel();
    };
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}