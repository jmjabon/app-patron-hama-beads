import { quantizeToGrid } from './quantizer.js';
import { applyMagicWand } from './background.js';
import {
  adjustContrastSaturation,
  sharpenImage,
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

    // 1. Borrado de fondo SOBRE LA IMAGEN ORIGINAL (alta resolución, antes de pixelar)
    if (settings.bgPoints && settings.bgPoints.length > 0) {
      pixels = applyMagicWand(
        pixels,
        srcWidth,
        srcHeight,
        settings.bgPoints,
        settings.bgTolerance ?? 22
      );
    }

    // 2. Contraste y saturación previos
    pixels = adjustContrastSaturation(
      pixels,
      settings.contrast || 0,
      settings.saturation || 0
    );

    // 3. Suavizado bilateral (solo en modo simplificado) o enfoque (en fotos/detalle)
    if (settings.simplifyLevel > 0) {
      pixels = bilateralFilter(pixels, srcWidth, srcHeight, settings.simplifyLevel);
    }
    if (settings.sharpen > 0) {
      pixels = sharpenImage(pixels, srcWidth, srcHeight, settings.sharpen);
    }

    // 4. Reducción por promedio de área a la matriz exacta de pinchos
    pixels = downscaleArea(pixels, srcWidth, srcHeight, targetWidth, targetHeight);

    // 5. Subpaleta K-Means SOLO si el usuario pide limitar colores por debajo de la paleta
    const activePalette =
      settings.maxColors && settings.maxColors < palette.length
        ? selectBestSubPalette(pixels, targetWidth, targetHeight, palette, settings.maxColors)
        : palette;

    // 6. Mapeo perceptivo CIEDE2000 + dithering regulable (clave para fotografía)
    let grid = quantizeToGrid(pixels, targetWidth, targetHeight, activePalette, {
      dithering: Boolean(settings.dithering),
      ditherStrength: settings.ditherStrength ?? 0.55
    });

    // 7. Limpieza de cuentas aisladas (solo si el usuario sube el nivel > 1)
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