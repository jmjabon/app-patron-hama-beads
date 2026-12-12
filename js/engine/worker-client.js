let worker = null;
let jobCounter = 0;
let latestJobId = 0;
const pendingJobs = new Map();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL('./image-worker.js', import.meta.url), {
      type: 'module'
    });

    worker.onmessage = (event) => {
      const { jobId, width, height, gridBuffer, error } = event.data;
      const entry = pendingJobs.get(jobId);
      pendingJobs.delete(jobId);
      if (!entry) return;

      if (jobId !== latestJobId) {
        entry.resolve({ cancelled: true });
        return;
      }

      if (error) {
        entry.reject(new Error(error));
      } else {
        entry.resolve({
          cancelled: false,
          width,
          height,
          grid: new Uint8Array(gridBuffer)
        });
      }
    };

    worker.onerror = (err) => {
      pendingJobs.forEach((entry) => entry.reject(err));
      pendingJobs.clear();
    };
  }
  return worker;
}

/**
 * Extrae ImageData en una resolución intermedia segura para Safari iOS
 * (máximo 2x el tamaño destino y tope de 340px en el lado largo cuando hay filtro bilateral).
 */
function extractSafeImageData(sourceImage, targetW, targetH, useBilateral) {
  const maxSide = useBilateral ? 340 : 480;
  const mult = useBilateral ? 2 : 2;
  let srcW = Math.max(targetW, Math.round(targetW * mult));
  let srcH = Math.max(targetH, Math.round(targetH * mult));

  const longest = Math.max(srcW, srcH);
  if (longest > maxSide) {
    const ratio = maxSide / longest;
    srcW = Math.max(targetW, Math.round(srcW * ratio));
    srcH = Math.max(targetH, Math.round(srcH * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = srcW;
  canvas.height = srcH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  // Encaje tipo "contain" centrado sobre fondo transparente (no deforma el dibujo)
  ctx.clearRect(0, 0, srcW, srcH);
  const imgW = sourceImage.naturalWidth || sourceImage.width;
  const imgH = sourceImage.naturalHeight || sourceImage.height;
  const scale = Math.min(srcW / imgW, srcH / imgH);
  const drawW = imgW * scale;
  const drawH = imgH * scale;
  const dx = (srcW - drawW) * 0.5;
  const dy = (srcH - drawH) * 0.5;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceImage, dx, dy, drawW, drawH);

  const imageData = ctx.getImageData(0, 0, srcW, srcH);

  // Liberación inmediata de RAM en WebKit iOS
  canvas.width = 0;
  canvas.height = 0;

  return {
    rgbaBuffer: imageData.data.buffer,
    srcWidth: srcW,
    srcHeight: srcH
  };
}

/**
 * Lanza la conversión en el Web Worker y devuelve { cancelled, width, height, grid }.
 */
export function runPatternConversion({
  sourceImage,
  targetWidth,
  targetHeight,
  settings,
  palette
}) {
  const w = getWorker();
  const jobId = ++jobCounter;
  latestJobId = jobId;

  const { rgbaBuffer, srcWidth, srcHeight } = extractSafeImageData(
    sourceImage,
    targetWidth,
    targetHeight,
    (settings.simplifyLevel || 0) > 0
  );

  // Serializamos solo los campos necesarios de la paleta
  const lightPalette = palette.map((c) => ({
    id: c.id,
    rgb: c.rgb,
    lab: c.lab
  }));

  return new Promise((resolve, reject) => {
    pendingJobs.set(jobId, { resolve, reject });

    w.postMessage(
      {
        jobId,
        rgbaBuffer,
        srcWidth,
        srcHeight,
        targetWidth,
        targetHeight,
        settings,
        palette: lightPalette
      },
      [rgbaBuffer]
    );
  });
}