import { store, showToast, setLoading } from '../core/store.js';
import {
  getAllProjects,
  deleteProject,
  savePersonalStock,
  buildBackupJSON,
  restoreBackupJSON
} from '../core/storage-idb.js';
import { navigateTo } from './router.js';

let container = null;

export function initMenuScreen() {
  container = document.getElementById('screen-menu');
  bindGlobalInputs();
  renderMenu();
}

export async function onMenuEnter() {
  store.projects = await getAllProjects();
  renderMenu();
}

function bindGlobalInputs() {
  const imgInput = document.getElementById('global-image-input');
  const backupInput = document.getElementById('global-backup-input');

  imgInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await handleImageFile(file);
  });

  backupInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const count = await restoreBackupJSON(text);
      store.projects = await getAllProjects();
      renderMenu();
      showToast(`Respaldo importado (${count} proyectos).`);
    } catch (err) {
      showToast(err.message || 'No se pudo importar el respaldo.');
    }
  });
}

/**
 * Carga la foto del usuario y la normaliza a un máximo de 1200px para no saturar Safari iOS.
 */
async function handleImageFile(file) {
  setLoading(true, 'Cargando imagen…');
  try {
    const { img, dataUrl } = await loadAndNormalizeImage(file, 1200);
    const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 28) || 'Mi patrón';

    store.sourceImage = img;
    store.sourceDataUrl = dataUrl;
    store.currentProject = store.createBlankProject(baseName, dataUrl);

    setLoading(false);
    navigateTo('setup', { isNew: true });
  } catch (err) {
    setLoading(false);
    showToast('Error al leer la imagen seleccionada.');
    console.error(err);
  }
}

export function loadImageFromDataUrl(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = dataUrl;
  });
}

function loadAndNormalizeImage(file, maxSide = 1200) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const rawImg = new Image();
    rawImg.onload = () => {
      try {
        let w = rawImg.naturalWidth;
        let h = rawImg.naturalHeight;
        if (Math.max(w, h) > maxSide) {
          const ratio = maxSide / Math.max(w, h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(rawImg, 0, 0, w, h);

        // PNG conserva transparencia si el usuario sube un sticker/render sin fondo
        const dataUrl = canvas.toDataURL('image/png');
        canvas.width = 0;
        canvas.height = 0;
        URL.revokeObjectURL(url);

        const normImg = new Image();
        normImg.onload = () => resolve({ img: normImg, dataUrl });
        normImg.onerror = reject;
        normImg.src = dataUrl;
      } catch (e) {
        URL.revokeObjectURL(url);
        reject(e);
      }
    };
    rawImg.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    rawImg.src = url;
  });
}

function renderMenu() {
  if (!container) return;

  const projectsHtml =
    store.projects.length === 0
      ? `<div class="empty-state">
           <p>Todavía no tienes patrones guardados.</p>
           <p style="font-size:13px;">Sube una imagen o ilustración para crear tu primer diseño Hama Mini.</p>
         </div>`
      : `<div class="projects-grid">
           ${store.projects
             .map(
               (p) => `
             <article class="project-card" data-id="${p.id}">
               <div class="project-thumb">
                 ${p.thumbnail ? `<img src="${p.thumbnail}" alt="${escapeHtml(p.name)}">` : '<span>Sin vista</span>'}
               </div>
               <div class="project-meta">
                 <div class="project-name">${escapeHtml(p.name)}</div>
                 <div class="project-sub">${p.dimensions.width}×${p.dimensions.height} pinchos</div>
                 <div class="project-actions">
                   <button class="btn btn-primary" style="flex:1; min-height:34px; padding:4px 8px; font-size:12px;" data-action="edit" data-id="${p.id}">Editar</button>
                   <button class="btn" style="flex:1; min-height:34px; padding:4px 8px; font-size:12px;" data-action="guide" data-id="${p.id}">Montar</button>
                   <button class="btn btn-danger btn-icon" style="width:34px; height:34px; min-height:34px;" data-action="delete" data-id="${p.id}" title="Eliminar">✕</button>
                 </div>
               </div>
             </article>`
             )
             .join('')}
         </div>`;

  container.innerHTML = `
    <header class="topbar">
      <h1 class="topbar-title">Hama Mini Studio</h1>
      <div class="topbar-group">
        <button class="btn btn-ghost" id="btn-open-stock">Mi Stock (${store.personalStock.size})</button>
      </div>
    </header>

    <main class="menu-scroll">
      <section class="hero-card">
        <div>
          <strong style="font-size:17px;">Nuevo patrón Hama Mini (57×57)</strong>
          <p style="margin:4px 0 0; font-size:13px; color:var(--text-secondary);">
            Soporte multiplaca 15×15 cm, modo simplificado, borrado de fondo y retoque táctil pincho a pincho.
          </p>
        </div>
        <button class="btn btn-primary btn-block" id="btn-new-image">
          + Elegir imagen del carrete
        </button>
      </section>

      <section>
        <div class="field-row" style="margin-bottom:10px;">
          <strong style="font-size:15px;">Mis proyectos (${store.projects.length})</strong>
          <div class="topbar-group">
            <button class="btn btn-ghost" style="font-size:12px;" id="btn-export-backup">Exportar JSON</button>
            <button class="btn btn-ghost" style="font-size:12px;" id="btn-import-backup">Importar</button>
          </div>
        </div>
        ${projectsHtml}
      </section>
    </main>
  `;

  container.querySelector('#btn-new-image')?.addEventListener('click', () => {
    document.getElementById('global-image-input').click();
  });

  container.querySelector('#btn-open-stock')?.addEventListener('click', openStockModal);

  container.querySelector('#btn-export-backup')?.addEventListener('click', async () => {
    const json = await buildBackupJSON();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hama-mini-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast('Copia de seguridad descargada.');
  });

  container.querySelector('#btn-import-backup')?.addEventListener('click', () => {
    document.getElementById('global-backup-input').click();
  });

  container.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const action = btn.dataset.action;
      const project = store.projects.find((p) => p.id === id);
      if (!project) return;

      if (action === 'delete') {
        if (!confirm(`¿Eliminar el proyecto "${project.name}"?`)) return;
        await deleteProject(id);
        store.projects = await getAllProjects();
        renderMenu();
        showToast('Proyecto eliminado.');
        return;
      }

      store.currentProject = project;
      if (project.sourceDataUrl) {
        try {
          store.sourceImage = await loadImageFromDataUrl(project.sourceDataUrl);
          store.sourceDataUrl = project.sourceDataUrl;
        } catch {
          store.sourceImage = null;
        }
      } else {
        store.sourceImage = null;
      }

      navigateTo(action === 'guide' ? 'guide' : 'editor');
    });
  });
}

function openStockModal() {
  const root = document.getElementById('modal-root');
  const tempSet = new Set(store.personalStock);

  const renderModal = () => {
    root.innerHTML = `
      <div class="modal-sheet">
        <div class="modal-header">
          <strong>Mi Stock Hama Mini (${tempSet.size}/${store.palette.length})</strong>
          <button class="btn btn-ghost" id="stock-close">Cerrar</button>
        </div>
        <div class="modal-body">
          <p style="margin:0 0 12px; font-size:13px; color:var(--text-secondary);">
            Marca los colores que tienes en casa. Al activar "Usar mi stock" en la conversión, el motor solo usará estas bolsas.
          </p>
          <div class="topbar-group" style="margin-bottom:12px;">
            <button class="btn" style="flex:1; min-height:34px; font-size:12px;" id="stock-all">Marcar todos</button>
            <button class="btn" style="flex:1; min-height:34px; font-size:12px;" id="stock-none">Desmarcar todos</button>
          </div>
          <div class="stock-grid">
            ${store.palette
              .map(
                (c) => `
              <button class="stock-chip ${tempSet.has(c.id) ? 'is-owned' : ''}" data-color-id="${c.id}">
                <span class="swatch" style="width:22px; height:22px; min-width:22px; background:${c.hex};"></span>
                <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                  <strong>${c.code}</strong>${c.name}
                </span>
              </button>`
              )
              .join('')}
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-primary btn-block" id="stock-save">Guardar stock</button>
        </div>
      </div>
    `;

    root.querySelector('#stock-close').onclick = closeModal;
    root.querySelector('#stock-all').onclick = () => {
      store.palette.forEach((c) => tempSet.add(c.id));
      renderModal();
    };
    root.querySelector('#stock-none').onclick = () => {
      tempSet.clear();
      renderModal();
    };
    root.querySelectorAll('[data-color-id]').forEach((chip) => {
      chip.onclick = () => {
        const id = Number(chip.dataset.colorId);
        if (tempSet.has(id)) tempSet.delete(id);
        else tempSet.add(id);
        renderModal();
      };
    });
    root.querySelector('#stock-save').onclick = async () => {
      if (tempSet.size === 0) {
        showToast('Selecciona al menos 1 color.');
        return;
      }
      store.personalStock = tempSet;
      await savePersonalStock(tempSet);
      closeModal();
      renderMenu();
      showToast(`Stock guardado (${tempSet.size} colores).`);
    };
  };

  root.classList.add('is-open');
  root.setAttribute('aria-hidden', 'false');
  renderModal();
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  root.classList.remove('is-open');
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = '';
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}