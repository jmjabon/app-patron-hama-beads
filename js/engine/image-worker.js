import { quantizeToGrid } from './quantizer.js';
import { applyMagicWand } from './background.js';
import {
  adjustContrastSaturation,
  bilateralFilter,
  downscaleArea,
  selectBestSubPalette,
  cleanIsolatedBeads
} from './simplify.js';

self.onmessage = (event) => {
  const {
    jobId,
    rgbaBuffer,
    srcWidth,
    srcHeight,
    targetWidth,
    targetHeight,
    settings,
    palette
  } = event.data;

  try {
    let pixels = new Uint8ClampedArray(rgbaBuffer);

    // 1. Contraste y saturación previos
    pixels = adjustContrastSaturation(
      pixels,
      settings.contrast || 0,
      settings.saturation || 0
    );

    // 2. Filtro bilateral (preserva bordes, aplana sombras y texturas)
    if (settings.simplifyLevel > 0) {
      pixels = bilateralFilter(pixels, srcWidth, srcHeight, settings.simplifyLevel);
    }

    // 3. Reducción por promedio de área a la matriz exacta de pinchos
    pixels = downscaleArea(pixels, srcWidth, srcHeight, targetWidth, targetHeight);

    // 4. Borrado de fondo por varita mágica (pinchos vacíos = alpha 0)
    if (settings.bgPoints && settings.bgPoints.length > 0) {
      pixels = applyMagicWand(
        pixels,
        targetWidth,
        targetHeight,
        settings.bgPoints,
        settings.bgTolerance ?? 22
      );
    }

    // 5. Subpaleta óptima con K-Means++ si se limita el número de colores
    const activePalette = selectBestSubPalette(
      pixels,
      targetWidth,
      targetHeight,
      palette,
      settings.maxColors
    );

    // 6. Mapeo perceptivo CIEDE2000 + dithering opcional
    let grid = quantizeToGrid(pixels, targetWidth, targetHeight, activePalette, {
      dithering: Boolean(settings.dithering),
      ditherStrength: settings.ditherStrength ?? 0.45
    });

    // 7. Limpieza de cuentas aisladas ("confeti")
    if (settings.minClusterSize > 1) {
      grid = cleanIsolatedBeads(grid, targetWidth, targetHeight, settings.minClusterSize);
    }

    self.postMessage(
      {
        jobId,
        width: targetWidth,
        height: targetHeight,
        gridBuffer: grid.buffer
      },
      [grid.buffer]
    );
  } catch (err) {
    self.postMessage({
      jobId,
      error: err?.message || 'Error procesando la imagen en el motor.'
    });
  }
};