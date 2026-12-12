import { store, showToast } from './core/store.js';
import { getAllProjects, loadPersonalStock } from './core/storage-idb.js';
import { registerScreen, navigateTo } from './ui/router.js';
import { initMenuScreen, onMenuEnter } from './ui/screen-menu.js';
import { initSetupScreen, onSetupEnter, onSetupLeave } from './ui/screen-setup.js';
import { initEditorScreen, onEditorEnter, onEditorLeave } from './ui/screen-editor.js';
import { initGuideScreen, onGuideEnter, onGuideLeave } from './ui/screen-guide.js';

async function bootstrap() {
  try {
    // 1. Cargar paleta oficial de Hama Beads Mini
    const res = await fetch('./data/hama-mini-palette.json');
    if (!res.ok) throw new Error('No se pudo cargar la paleta Hama Mini.');
    const rawPalette = await res.json();
    store.setPalette(rawPalette);

    // 2. Restaurar stock personal y proyectos desde IndexedDB
    const savedStock = await loadPersonalStock();
    if (Array.isArray(savedStock) && savedStock.length > 0) {
      store.personalStock = new Set(savedStock);
    }
    store.projects = await getAllProjects();

    // 3. Inicializar y registrar las 4 pantallas
    initMenuScreen();
    initSetupScreen();
    initEditorScreen();
    initGuideScreen();

    registerScreen('menu', { onEnter: onMenuEnter });
    registerScreen('setup', { onEnter: onSetupEnter, onLeave: onSetupLeave });
    registerScreen('editor', { onEnter: onEditorEnter, onLeave: onEditorLeave });
    registerScreen('guide', { onEnter: onGuideEnter, onLeave: onGuideLeave });

    navigateTo('menu');

    // 4. Registrar Service Worker para funcionamiento 100% offline en iOS
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch((err) => {
          console.warn('Service Worker no registrado:', err);
        });
      });
    }
  } catch (err) {
    console.error(err);
    showToast('Error iniciando la aplicación.');
  }
}

bootstrap();