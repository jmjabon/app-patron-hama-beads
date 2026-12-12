import { store, computeInventory, showToast } from '../core/store.js';
import { editorHistory } from '../core/history.js';
import { saveProject } from '../core/storage-idb.js';
import { generateProjectThumbnail } from '../core/export-service.js';
import { CanvasViewport } from '../canvas/viewport.js';
import { renderPatternCanvas } from '../canvas/renderer.js';
import { paintLine, pickColor, floodFill } from '../canvas/tools.js';
import { navigateTo } from './router.js';
import { closeModal } from './screen-menu.js';

let container = null;
let canvas = null;
let viewport = null;
let lastCell = null;
let strokeChanged = false;
let saveDebounce = null;

export function initEditorScreen() {
  container = document.getElementById('screen-editor');
}

export function onEditorEnter() {
  if (!store.currentProject) {
    navigateTo('menu');
    return;
  }

  editorHistory.reset(store.currentProject.grid);
  renderLayout();
  initCanvas();
  renderPaletteStrip();
  updateUndoButtons();
}

export function onEditorLeave() {
  if (saveDebounce) clearTimeout(saveDebounce);
  persistProjectSilent();
  viewport?.destroy();
  viewport = null;
}

function renderLayout() {
  const project = store.currentProject;
  const ed = store.editor;

  container.innerHTML = `
    <header class="topbar">
      <div class="topbar-group">
        <button class="btn btn-ghost" id="ed-back">← Menú</button>
        <button class="btn btn-icon" id="ed-undo" title="Deshacer">↶</button>
        <button class="btn btn-icon" id="ed-redo" title="Rehacer">↷</button>
      </div>
      <div class="topbar-group">
        ${store.sourceImage ? `<button class="btn btn-ghost" id="ed-setup" style="font-size:12px;">Ajustes</button>` : ''}
        <button class="btn btn-primary" id="ed-guide">Montar →</button>
      </div>
    </header>

    <div class="workspace">
      <div class="canvas-stage">
        <canvas id="editor-canvas"></canvas>
        <div class="canvas-hud">
          <div class="pill-badge" id="ed-active-badge"></div>
          <div class="topbar-group">
            <button class="pill-badge" id="ed-toggle-grid">${ed.showGrid ? 'Rejilla: Sí' : 'Rejilla: No'}</button>
            <button class="pill-badge" id="ed-fit">Centrar</button>
          </div>
        </div>
      </div>

      <aside class="control-panel control-panel--compact">
        ${
          store.sourceImage
            ? `
          <div style="padding:8px 14px 4px; border-bottom:1px solid var(--border-subtle);">
            <div class="field-row">
              <span class="field-label" style="font-size:12px;">Calco imagen original (Onion-Skin)</span>
              <span class="field-value" id="ed-onion-val">${Math.round(ed.onionOpacity * 100)}%</span>
            </div>
            <input type="range" id="ed-onion" min="0" max="65" step="5" value="${Math.round(ed.onionOpacity * 100)}">
          </div>`
            : ''
        }

        <div class="palette-strip" id="ed-palette-strip"></div>

        <div class="toolbar-row">
          <button class="btn ${ed.tool === 'brush' ? 'is-active' : ''}" data-tool="brush">✎ Pincel</button>
          <button class="btn ${ed.tool === 'eraser' ? 'is-active' : ''}" data-tool="eraser">⌫ Borrar</button>
          <button class="btn ${ed.tool === 'fill' ? 'is-active' : ''}" data-tool="fill">▧ Cubo</button>
          <button class="btn ${ed.tool === 'eyedropper' ? 'is-active' : ''}" data-tool="eyedropper">◎ Color</button>
        </div>
      </aside>
    </div>
  `;

  container.querySelector('#ed-back').onclick = async () => {
    await persistProjectSilent();
    navigateTo('menu');
  };

  const setupBtn = container.querySelector('#ed-setup');
  if (setupBtn) setupBtn.onclick = () => navigateTo('setup');

  container.querySelector('#ed-guide').onclick = async () => {
    await persistProjectSilent();
    navigateTo('guide');
  };

  container.querySelector('#ed-undo').onclick = () => {
    const prev = editorHistory.undo();
    if (prev) {
      project.grid = prev;
      drawEditor();
      updateUndoButtons();
      renderPaletteStrip();
      scheduleSilentSave();
    }
  };

  container.querySelector('#ed-redo').onclick = () => {
    const next = editorHistory.redo();
    if (next) {
      project.grid = next;
      drawEditor();
      updateUndoButtons();
      renderPaletteStrip();
      scheduleSilentSave();
    }
  };

  container.querySelector('#ed-fit').onclick = () => viewport?.fitToGrid();

  container.querySelector('#ed-toggle-grid').onclick = (e) => {
    ed.showGrid = !ed.showGrid;
    e.target.textContent = ed.showGrid ? 'Rejilla: Sí' : 'Rejilla: No';
    drawEditor();
  };

  const onionInput = container.querySelector('#ed-onion');
  if (onionInput) {
    onionInput.oninput = () => {
      const pct = Number(onionInput.value);
      ed.onionOpacity = pct / 100;
      container.querySelector('#ed-onion-val').textContent = `${pct}%`;
      drawEditor();
    };
  }

  container.querySelectorAll('[data-tool]').forEach((btn) => {
    btn.onclick = () => {
      ed.tool = btn.dataset.tool;
      container.querySelectorAll('[data-tool]').forEach((b) =>
        b.classList.toggle('is-active', b.dataset.tool === ed.tool)
      );
      updateActiveBadge();
    };
  });

  updateActiveBadge();
}

function initCanvas() {
  const project = store.currentProject;
  canvas = container.querySelector('#editor-canvas');
  viewport = new CanvasViewport(canvas, {
    interactionMode: 'draw',
    onRender: drawEditor,
    onStrokeStart: handleStrokeStart,
    onStrokeMove: handleStrokeMove,
    onStrokeEnd: handleStrokeEnd
  });
  viewport.setGridSize(project.dimensions.width, project.dimensions.height);
  viewport.fitToGrid();
}

function drawEditor() {
  if (!canvas || !viewport || !store.currentProject) return;
  const ed = store.editor;
  renderPatternCanvas(canvas, viewport, store.currentProject, {
    showGrid: ed.showGrid,
    showBoardLines: ed.showBoardLines,
    onionImage: store.sourceImage,
    onionOpacity: ed.onionOpacity
  });
}

function handleStrokeStart(cell) {
  if (!cell.inBounds) return;
  const project = store.currentProject;
  const ed = store.editor;
  lastCell = cell;
  strokeChanged = false;

  if (ed.tool === 'eyedropper') {
    const picked = pickColor(project, cell.x, cell.y);
    if (picked > 0) {
      ed.activeColorId = picked;
      ed.tool = 'brush';
      container.querySelectorAll('[data-tool]').forEach((b) =>
        b.classList.toggle('is-active', b.dataset.tool === 'brush')
      );
      renderPaletteStrip();
      updateActiveBadge();
      const c = store.paletteById.get(picked);
      if (c) showToast(`Color: ${c.code} ${c.name}`, 1400);
    }
    return;
  }

  if (ed.tool === 'fill') {
    const changed = floodFill(project, cell.x, cell.y, ed.activeColorId);
    if (changed) {
      editorHistory.push(project.grid);
      updateUndoButtons();
      renderPaletteStrip();
      drawEditor();
      scheduleSilentSave();
    }
    return;
  }

  const targetColor = ed.tool === 'eraser' ? 0 : ed.activeColorId;
  if (paintLine(project, cell.x, cell.y, cell.x, cell.y, targetColor)) {
    strokeChanged = true;
    drawEditor();
  }
}

function handleStrokeMove(cell) {
  if (!cell.inBounds || !lastCell) return;
  const ed = store.editor;
  if (ed.tool !== 'brush' && ed.tool !== 'eraser') return;
  if (cell.x === lastCell.x && cell.y === lastCell.y) return;

  const targetColor = ed.tool === 'eraser' ? 0 : ed.activeColorId;
  if (paintLine(store.currentProject, lastCell.x, lastCell.y, cell.x, cell.y, targetColor)) {
    strokeChanged = true;
    drawEditor();
  }
  lastCell = cell;
}

function handleStrokeEnd() {
  if (strokeChanged) {
    editorHistory.push(store.currentProject.grid);
    updateUndoButtons();
    renderPaletteStrip();
    scheduleSilentSave();
  }
  strokeChanged = false;
  lastCell = null;
}

function renderPaletteStrip() {
  const strip = container.querySelector('#ed-palette-strip');
  if (!strip || !store.currentProject) return;

  const inv = computeInventory(store.currentProject);
  const usedIds = new Set(inv.items.map((i) => i.id));
  const activeId = store.editor.activeColorId;

  const list = inv.items.map((i) => i.color);
  if (!usedIds.has(activeId)) {
    const activeColor = store.paletteById.get(activeId);
    if (activeColor) list.unshift(activeColor);
  }

  strip.innerHTML = `
    <button class="btn btn-icon" id="ed-add-color" title="Elegir otro color Hama Mini" style="min-width:34px; width:34px; height:34px; border-radius:50%;">+</button>
    ${list
      .map(
        (c) => `
      <button class="swatch ${c.id === activeId ? 'is-selected' : ''}"
        style="background:${c.hex};"
        data-pick-id="${c.id}"
        title="${c.code} ${c.name}"></button>`
      )
      .join('')}
  `;

  strip.querySelector('#ed-add-color').onclick = openAllColorsModal;
  strip.querySelectorAll('[data-pick-id]').forEach((btn) => {
    btn.onclick = () => {
      store.editor.activeColorId = Number(btn.dataset.pickId);
      if (store.editor.tool === 'eraser') {
        store.editor.tool = 'brush';
        container.querySelectorAll('[data-tool]').forEach((b) =>
          b.classList.toggle('is-active', b.dataset.tool === 'brush')
        );
      }
      renderPaletteStrip();
      updateActiveBadge();
    };
  });
}

function openAllColorsModal() {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-sheet">
      <div class="modal-header">
        <strong>Catálogo Hama Mini</strong>
        <button class="btn btn-ghost" id="pal-close">Cerrar</button>
      </div>
      <div class="modal-body">
        <div class="stock-grid">
          ${store.palette
            .map(
              (c) => `
            <button class="stock-chip ${c.id === store.editor.activeColorId ? 'is-owned' : ''}" data-choose="${c.id}">
              <span class="swatch" style="width:22px; height:22px; min-width:22px; background:${c.hex};"></span>
              <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                <strong>${c.code}</strong> ${c.name}
              </span>
            </button>`
            )
            .join('')}
        </div>
      </div>
    </div>
  `;

  root.classList.add('is-open');
  root.setAttribute('aria-hidden', 'false');
  root.querySelector('#pal-close').onclick = closeModal;
  root.querySelectorAll('[data-choose]').forEach((btn) => {
    btn.onclick = () => {
      store.editor.activeColorId = Number(btn.dataset.choose);
      store.editor.tool = 'brush';
      closeModal();
      renderPaletteStrip();
      updateActiveBadge();
    };
  });
}

function updateActiveBadge() {
  const badge = container.querySelector('#ed-active-badge');
  if (!badge) return;
  const ed = store.editor;
  if (ed.tool === 'eraser') {
    badge.innerHTML = `<span>⌫ Borrador (pincho vacío)</span>`;
    return;
  }
  const c = store.paletteById.get(ed.activeColorId);
  badge.innerHTML = c
    ? `<span style="width:12px; height:12px; border-radius:50%; background:${c.hex}; border:1px solid #fff;"></span>
       <span>${c.code} ${c.name}</span>`
    : 'Selecciona color';
}

function updateUndoButtons() {
  const u = container.querySelector('#ed-undo');
  const r = container.querySelector('#ed-redo');
  if (u) u.disabled = !editorHistory.canUndo();
  if (r) r.disabled = !editorHistory.canRedo();
}

function scheduleSilentSave() {
  if (saveDebounce) clearTimeout(saveDebounce);
  saveDebounce = setTimeout(persistProjectSilent, 600);
}

async function persistProjectSilent() {
  const project = store.currentProject;
  if (!project) return;
  project.thumbnail = generateProjectThumbnail(project);
  await saveProject(project);
}