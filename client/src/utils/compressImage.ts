/**
 * Client-side photo compression for large phone-camera uploads (receipts & essay solutions).
 * Skips PDFs and already-small images; converts oversized images to clean JPEG with
 * matching .jpg extension so server extension/MIME anti-spoofing checks always pass.
 */
export interface CompressImageOptions {
  maxDimension?: number;
  maxBytes?: number;
  quality?: number;
  format?: 'jpeg' | 'webp';
}

function replaceExtension(filename: string, ext: 'jpg' | 'webp'): string {
  const dot = filename.lastIndexOf('.');
  const base = dot > 0 ? filename.slice(0, dot) : filename;
  const safe = base.replace(/[/\\]/g, '_').slice(0, 170) || 'photo';
  return `${safe}.${ext}`;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('IMAGE_DECODE_FAILED'));
    };
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: 'image/jpeg' | 'image/webp',
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
}

export async function compressPhotoIfNeeded(
  file: File,
  options: CompressImageOptions = {},
): Promise<File> {
  const maxDimension = options.maxDimension ?? 1800;
  const maxBytes = options.maxBytes ?? 400_000;
  const quality = options.quality ?? 0.84;
  const wantWebp = options.format === 'webp';

  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    return file;
  }
  const mustConvertWebpToJpeg = !wantWebp && file.type === 'image/webp';
  if (!mustConvertWebpToJpeg && file.size <= maxBytes && (!wantWebp || file.type === 'image/webp')) {
    return file;
  }
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return file;
  }

  try {
    const img = await loadImage(file);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) return file;

    const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let targetMime: 'image/jpeg' | 'image/webp' = wantWebp ? 'image/webp' : 'image/jpeg';
    let blob = await canvasToBlob(canvas, targetMime, quality);
    if (wantWebp && (!blob || blob.type !== 'image/webp')) {
      targetMime = 'image/jpeg';
      blob = await canvasToBlob(canvas, targetMime, quality);
    }
    if (blob && blob.size > 4_500_000) {
      blob = await canvasToBlob(canvas, targetMime, 0.7);
    }
    if (!blob || (!mustConvertWebpToJpeg && blob.size >= file.size)) {
      return file;
    }

    const ext = targetMime === 'image/webp' ? 'webp' : 'jpg';
    return new File([blob], replaceExtension(file.name, ext), {
      type: targetMime,
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  }
}
