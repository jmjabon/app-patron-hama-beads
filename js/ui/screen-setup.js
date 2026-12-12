import { BOARD_SIZE, store, showToast, computeInventory } from '../core/store.js';
import { saveProject } from '../core/storage-idb.js';
import { generateProjectThumbnail } from '../core/export-service.js';
import { runPatternConversion } from '../engine/worker-client.js';
import { CanvasViewport } from '../canvas/viewport.js';
import { renderPatternCanvas } from '../canvas/renderer.js';
import { navigateTo } from './router.js';

let container = null;
let canvas = null;
let viewport = null;
let activeTab = 'size'; // 'size' | 'bg' | 'style'
let debounceTimer = null;
let isBusy = false;

export function initSetupScreen() {
  container = document.getElementById('screen-setup');
}

export function onSetupEnter() {
  if (!store.currentProject || !store.sourceImage) {
    navigateTo('menu');
    return;
  }
  activeTab = 'size';
  renderLayout();
  initCanvas();
  scheduleConversion(true);
}

export function onSetupLeave() {
  if (debounceTimer) clearTimeout(debounceTimer);
  viewport?.destroy();
  viewport = null;
}

function renderLayout() {
  const project = store.currentProject;
  container.innerHTML = `
    <header class="topbar">
      <div class="topbar-group">
        <button class="btn btn-ghost" id="setup-back">← Volver</button>
        <input id="setup-name" type="text" value="${escapeAttr(project.name)}"
          style="background:transparent; border:none; border-bottom:1px solid var(--border-subtle); padding:4px 2px; font-weight:600; width:150px;">
      </div>
      <button class="btn btn-primary" id="setup-next">Editar →</button>
    </header>

    <div class="workspace">
      <div class="canvas-stage">
        <canvas id="setup-canvas"></canvas>
        <div class="canvas-hud">
          <div class="pill-badge" id="setup-stats">Calculando…</div>
          <button class="pill-badge" id="setup-fit">Centrar</button>
        </div>
      </div>

      <aside class="control-panel">
        <div class="tab-bar">
          <button class="tab-btn ${activeTab === 'size' ? 'is-active' : ''}" data-tab="size">1. Tamaño</button>
          <button class="tab-btn ${activeTab === 'bg' ? 'is-active' : ''}" data-tab="bg">2. Fondo</button>
          <button class="tab-btn ${activeTab === 'style' ? 'is-active' : ''}" data-tab="style">3. Simplificar</button>
        </div>
        <div class="panel-scroll" id="setup-tab-content"></div>
      </aside>
    </div>
  `;

  container.querySelector('#setup-back').onclick = () => navigateTo('menu');
  container.querySelector('#setup-name').onchange = (e) => {
    project.name = e.target.value.trim() || 'Mi patrón';
  };
  container.querySelector('#setup-fit').onclick = () => viewport?.fitToGrid();

  container.querySelector('#setup-next').onclick = async () => {
    project.thumbnail = generateProjectThumbnail(project);
    await saveProject(project);
    navigateTo('editor');
  };

  container.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.onclick = () => {
      activeTab = btn.dataset.tab;
      container.querySelectorAll('.tab-btn').forEach((b) =>
        b.classList.toggle('is-active', b.dataset.tab === activeTab)
      );
      renderTabContent();
    };
  });

  renderTabContent();
}

function initCanvas() {
  canvas = container.querySelector('#setup-canvas');
  viewport = new CanvasViewport(canvas, {
    interactionMode: 'view',
    onRender: drawPreview,
    onTap: (cell) => {
      if (activeTab !== 'bg' || !cell.inBounds) return;
      const s = store.currentProject.settings;
      s.bgPoints = [...(s.bgPoints || []), { xNorm: cell.normX, yNorm: cell.normY }];
      renderTabContent();
      scheduleConversion(false);
    }
  });
}

function drawPreview() {
  if (!canvas || !viewport || !store.currentProject) return;
  renderPatternCanvas(canvas, viewport, store.currentProject, {
    showGrid: true,
    showBoardLines: true
  });
}

function renderTabContent() {
  const host = container.querySelector('#setup-tab-content');
  const s = store.currentProject.settings;

  if (activeTab === 'size') {
    const presets = [
      { label: '1×1', cols: 1, rows: 1 },
      { label: '1×2', cols: 1, rows: 2 },
      { label: '2×1', cols: 2, rows: 1 },
      { label: '2×2', cols: 2, rows: 2 },
      { label: '2×3', cols: 2, rows: 3 },
      { label: '3×3', cols: 3, rows: 3 }
    ];

    host.innerHTML = `
      <div class="segmented">
        <button class="${s.mode === 'boards' ? 'is-active' : ''}" data-mode="boards">Multiplaca (57×57)</button>
        <button class="${s.mode === 'free' ? 'is-active' : ''}" data-mode="free">Tamaño libre (Mini)</button>
      </div>

      ${
        s.mode === 'boards'
          ? `
        <div class="field">
          <span class="field-label">Placas de 15×15 cm (57×57 pinchos cada una)</span>
          <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px;">
            ${presets
              .map(
                (pr) => `
              <button class="btn ${s.boardCols === pr.cols && s.boardRows === pr.rows ? 'is-active' : ''}"
                style="min-height:36px; font-size:13px;"
                data-cols="${pr.cols}" data-rows="${pr.rows}">
                ${pr.label}
              </button>`
              )
              .join('')}
          </div>
        </div>`
          : `
        <div class="field">
          <div class="field-row">
            <span class="field-label">Ancho de la figura (pinchos exactos)</span>
            <span class="field-value" id="val-free-w">${s.freeWidth} pinchos</span>
          </div>
          <input type="range" id="rng-free-w" min="15" max="114" step="1" value="${s.freeWidth}">
          <span style="font-size:12px; color:var(--text-muted);">
            Ideal para muñecos simples (20–40 pinchos) sin rellenar la placa completa.
          </span>
        </div>`
      }

      <div class="toggle-row">
        <div>
          <div style="font-size:13px; font-weight:600;">Usar solo mi stock (${store.personalStock.size} colores)</div>
          <div style="font-size:11px; color:var(--text-secondary);">Adapta el patrón a las bolsas que tienes en casa</div>
        </div>
        <label class="switch">
          <input type="checkbox" id="chk-stock" ${s.usePersonalStock ? 'checked' : ''}>
          <span class="switch-track"></span>
        </label>
      </div>
    `;

    host.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.onclick = () => {
        s.mode = btn.dataset.mode;
        renderTabContent();
        scheduleConversion(true);
      };
    });

    host.querySelectorAll('[data-cols]').forEach((btn) => {
      btn.onclick = () => {
        s.boardCols = Number(btn.dataset.cols);
        s.boardRows = Number(btn.dataset.rows);
        renderTabContent();
        scheduleConversion(true);
      };
    });

    const rngFree = host.querySelector('#rng-free-w');
    if (rngFree) {
      rngFree.oninput = () => {
        s.freeWidth = Number(rngFree.value);
        host.querySelector('#val-free-w').textContent = `${s.freeWidth} pinchos`;
        scheduleConversion(true);
      };
    }

    host.querySelector('#chk-stock').onchange = (e) => {
      s.usePersonalStock = e.target.checked;
      scheduleConversion(false);
    };
  } else if (activeTab === 'bg') {
    const count = s.bgPoints?.length || 0;
    host.innerHTML = `
      <p style="margin:0; font-size:13px; color:var(--text-secondary);">
        <strong>Varita mágica activa:</strong> toca cualquier zona del fondo en el patrón de arriba para vaciar esos pinchos.
      </p>

      <div class="field">
        <div class="field-row">
          <span class="field-label">Tolerancia de color</span>
          <span class="field-value" id="val-tol">${s.bgTolerance}</span>
        </div>
        <input type="range" id="rng-tol" min="4" max="55" value="${s.bgTolerance}">
      </div>

      <div class="topbar-group">
        <button class="btn" style="flex:1;" id="btn-bg-corners">Quitar 4 esquinas</button>
        <button class="btn btn-danger" style="flex:1;" id="btn-bg-clear" ${count === 0 ? 'disabled' : ''}>
          Restaurar (${count})
        </button>
      </div>
    `;

    host.querySelector('#rng-tol').oninput = (e) => {
      s.bgTolerance = Number(e.target.value);
      host.querySelector('#val-tol').textContent = s.bgTolerance;
      scheduleConversion(false);
    };

    host.querySelector('#btn-bg-corners').onclick = () => {
      s.bgPoints = [
        ...(s.bgPoints || []),
        { xNorm: 0.01, yNorm: 0.01 },
        { xNorm: 0.99, yNorm: 0.01 },
        { xNorm: 0.01, yNorm: 0.99 },
        { xNorm: 0.99, yNorm: 0.99 }
      ];
      renderTabContent();
      scheduleConversion(false);
    };

    host.querySelector('#btn-bg-clear').onclick = () => {
      s.bgPoints = [];
      renderTabContent();
      scheduleConversion(false);
    };
  } else if (activeTab === 'style') {
    host.innerHTML = `
      <div class="segmented">
        <button class="${s.preset === 'detailed' ? 'is-active' : ''}" data-preset="detailed">Detallado</button>
        <button class="${s.preset === 'simple' ? 'is-active' : ''}" data-preset="simple">Simplificado (Muñeco)</button>
      </div>

      <div class="field">
        <div class="field-row">
          <span class="field-label">Suavizado de texturas (Bilateral)</span>
          <span class="field-value" id="val-simp">${s.simplifyLevel}</span>
        </div>
        <input type="range" id="rng-simp" min="0" max="5" step="1" value="${s.simplifyLevel}">
      </div>

      <div class="field">
        <div class="field-row">
          <span class="field-label">Máximo de colores (K-Means)</span>
          <span class="field-value" id="val-colors">${s.maxColors}</span>
        </div>
        <input type="range" id="rng-colors" min="4" max="56" step="1" value="${s.maxColors}">
      </div>

      <div class="field">
        <div class="field-row">
          <span class="field-label">Limpieza de cuentas sueltas</span>
          <span class="field-value" id="val-clean">${s.minClusterSize}</span>
        </div>
        <input type="range" id="rng-clean" min="1" max="8" step="1" value="${s.minClusterSize}">
      </div>

      <div class="field">
        <div class="field-row">
          <span class="field-label">Contraste / Saturación</span>
          <span class="field-value" id="val-cs">${s.contrast} / ${s.saturation}</span>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <input type="range" id="rng-contrast" min="-30" max="35" value="${s.contrast}">
          <input type="range" id="rng-sat" min="-40" max="50" value="${s.saturation}">
        </div>
      </div>

      <div class="toggle-row">
        <span class="field-label" style="color:var(--text-primary);">Dithering (degradados en fotos)</span>
        <label class="switch">
          <input type="checkbox" id="chk-dither" ${s.dithering ? 'checked' : ''}>
          <span class="switch-track"></span>
        </label>
      </div>
    `;

    host.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.onclick = () => {
        s.preset = btn.dataset.preset;
        if (s.preset === 'simple') {
          s.simplifyLevel = 3;
          s.maxColors = 9;
          s.minClusterSize = 3;
          s.dithering = false;
          s.contrast = 12;
          s.saturation = 20;
        } else {
          s.simplifyLevel = 0;
          s.maxColors = 28;
          s.minClusterSize = 2;
          s.dithering = false;
          s.contrast = 4;
          s.saturation = 10;
        }
        renderTabContent();
        scheduleConversion(false);
      };
    });

    bindRange(host, '#rng-simp', '#val-simp', (v) => (s.simplifyLevel = v));
    bindRange(host, '#rng-colors', '#val-colors', (v) => (s.maxColors = v));
    bindRange(host, '#rng-clean', '#val-clean', (v) => (s.minClusterSize = v));

    const updateCS = () => {
      host.querySelector('#val-cs').textContent = `${s.contrast} / ${s.saturation}`;
      scheduleConversion(false);
    };
    host.querySelector('#rng-contrast').oninput = (e) => {
      s.contrast = Number(e.target.value);
      updateCS();
    };
    host.querySelector('#rng-sat').oninput = (e) => {
      s.saturation = Number(e.target.value);
      updateCS();
    };

    host.querySelector('#chk-dither').onchange = (e) => {
      s.dithering = e.target.checked;
      scheduleConversion(false);
    };
  }
}

function bindRange(host, inputSel, valSel, setter) {
  const el = host.querySelector(inputSel);
  const label = host.querySelector(valSel);
  el.oninput = () => {
    const v = Number(el.value);
    setter(v);
    label.textContent = String(v);
    scheduleConversion(false);
  };
}

function computeTargetDimensions(settings, img) {
  if (settings.mode === 'boards') {
    return {
      width: settings.boardCols * BOARD_SIZE,
      height: settings.boardRows * BOARD_SIZE
    };
  }
  const ratio = (img.naturalHeight || img.height) / (img.naturalWidth || img.width);
  const w = Math.max(12, Math.min(171, settings.freeWidth));
  const h = Math.max(12, Math.min(171, Math.round(w * ratio)));
  return { width: w, height: h };
}

function scheduleConversion(shouldFit = false) {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => executeConversion(shouldFit), 120);
}

async function executeConversion(shouldFit) {
  const project = store.currentProject;
  const img = store.sourceImage;
  if (!project || !img) return;

  const statsEl = container.querySelector('#setup-stats');
  if (statsEl) statsEl.textContent = 'Procesando…';
  isBusy = true;

  try {
    const { width, height } = computeTargetDimensions(project.settings, img);
    const activePalette = store.getActivePalette();

    const result = await runPatternConversion({
      sourceImage: img,
      targetWidth: width,
      targetHeight: height,
      settings: project.settings,
      palette: activePalette
    });

    if (result.cancelled) return;

    project.dimensions = { width: result.width, height: result.height };
    project.boards = {
      cols: Math.ceil(result.width / BOARD_SIZE),
      rows: Math.ceil(result.height / BOARD_SIZE)
    };
    project.grid = result.grid;

    viewport?.setGridSize(result.width, result.height);
    if (shouldFit) viewport?.fitToGrid();
    else drawPreview();

    const inv = computeInventory(project);
    if (statsEl) {
      statsEl.textContent = `${result.width}×${result.height} · ${inv.total} uds · ${inv.items.length} col`;
    }
  } catch (err) {
    showToast('Error al convertir imagen.');
    console.error(err);
  } finally {
    isBusy = false;
  }
}

function escapeAttr(str) {
  return String(str || '').replace(/"/g, '&quot;');
}