export function mimeFor(file: File): string {
  if (file.type === 'video/quicktime' || file.name.toLowerCase().endsWith('.mov')) {
    return 'video/quicktime';
  }
  return file.type;
}

export interface VideoProbeResult {
  durationSeconds: number | null;
  playable: 'ok' | 'unplayable' | 'unknown';
  width: number;
  height: number;
}

export async function probeVideoFile(file: File): Promise<VideoProbeResult> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return { durationSeconds: null, playable: 'unknown', width: 0, height: 0 };
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<VideoProbeResult>((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      const finish = (result: VideoProbeResult) => {
        clearTimeout(timer);
        video.onloadedmetadata = null;
        video.onerror = null;
        video.removeAttribute('src');
        video.load();
        resolve(result);
      };
      const timer = setTimeout(
        () => finish({ durationSeconds: null, playable: 'unknown', width: 0, height: 0 }),
        5000,
      );
      video.onloadedmetadata = () => {
        const dur = video.duration;
        const durationSeconds = Number.isFinite(dur) && dur > 0 ? Math.round(dur) : null;
        const width = video.videoWidth || 0;
        const height = video.videoHeight || 0;
        const hasVideoTrack = width > 0 && height > 0;
        finish({
          durationSeconds,
          playable: hasVideoTrack ? 'ok' : 'unplayable',
          width,
          height,
        });
      };
      video.onerror = () =>
        finish({ durationSeconds: null, playable: 'unplayable', width: 0, height: 0 });
      video.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
