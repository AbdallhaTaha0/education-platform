import { ApiError } from '../identity/errors.js';

export const MAX_ESSAY_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MiB

const ALLOWED: Record<string, { mime: 'image/jpeg' | 'image/png' | 'image/webp'; exts: string[]; ext: 'jpg' | 'png' | 'webp' }> = {
  jpg: { mime: 'image/jpeg', exts: ['jpg', 'jpeg'], ext: 'jpg' },
  png: { mime: 'image/png', exts: ['png'], ext: 'png' },
  webp: { mime: 'image/webp', exts: ['webp'], ext: 'webp' },
};

export interface ValidatedEssayImage {
  filename: string;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
  bytes: Buffer;
  size: number;
}

function fail(reason: string): never {
  throw new ApiError(400, 'VALIDATION_ERROR', `Invalid solution image: ${reason}.`, { field: 'image' });
}

export function essayStoragePrefix(studentId: string, assessmentId: string): string {
  return `essay-answers/${studentId}/${assessmentId}/`;
}

export function isValidEssayStorageKey(key: string): boolean {
  return /^essay-answers\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.(jpg|png|webp)$/i.test(
    key,
  );
}

function checkExtensionPair(filename: string, mime: string): 'jpg' | 'png' | 'webp' {
  const dot = filename.lastIndexOf('.');
  if (dot < 0 || filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
    fail('unsafe filename');
  }
  const ext = filename.slice(dot + 1).toLowerCase();
  for (const [kind, rule] of Object.entries(ALLOWED)) {
    if (rule.exts.includes(ext)) {
      if (mime !== rule.mime) fail('extension and content type do not match');
      return kind as 'jpg' | 'png' | 'webp';
    }
  }
  fail('unsupported file type (JPG, PNG or WebP only)');
}

function checkSignature(kind: 'jpg' | 'png' | 'webp', bytes: Buffer): void {
  if (kind === 'jpg') {
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) fail('not a JPEG image');
    if (bytes.lastIndexOf(Buffer.from([0xff, 0xd9])) < 2) {
      fail('truncated JPEG image');
    }
  } else if (kind === 'png') {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (bytes.length < 33 || !sig.every((b, i) => bytes[i] === b)) fail('not a PNG image');
    if (bytes.toString('ascii', 12, 16) !== 'IHDR') fail('malformed PNG image');
    if (!bytes.includes(Buffer.from('IEND'))) fail('truncated PNG image');
  } else {
    if (
      bytes.length < 12 ||
      bytes.toString('ascii', 0, 4) !== 'RIFF' ||
      bytes.toString('ascii', 8, 12) !== 'WEBP'
    ) {
      fail('not a WebP image');
    }
  }
}

export interface ValidatedEssayImageMeta {
  filename: string;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
  byteSize: number;
}

export function validateEssayImageMeta(
  filename: unknown,
  mime: unknown,
  byteSize: unknown,
): ValidatedEssayImageMeta {
  if (typeof filename !== 'string' || filename.length === 0 || filename.length > 180) {
    fail('unsafe filename');
  }
  if (typeof mime !== 'string') fail('unsupported file type');
  if (
    typeof byteSize !== 'number' ||
    !Number.isInteger(byteSize) ||
    byteSize <= 0 ||
    byteSize > MAX_ESSAY_IMAGE_BYTES
  ) {
    fail('image exceeds the 5 MiB limit');
  }
  const kind = checkExtensionPair(filename, mime);
  const rule = ALLOWED[kind]!;
  return { filename, mime: rule.mime, ext: rule.ext, byteSize };
}

export function validateEssayImage(
  filename: unknown,
  mime: unknown,
  base64: unknown,
): ValidatedEssayImage {
  if (typeof filename !== 'string' || filename.length === 0 || filename.length > 180) {
    fail('unsafe filename');
  }
  if (typeof mime !== 'string') fail('unsupported file type');
  if (typeof base64 !== 'string' || base64.length === 0) fail('empty image');
  if (base64.length > 7_100_000) fail('image exceeds the 5 MiB limit');
  const kind = checkExtensionPair(filename, mime);
  let bytes: Buffer;
  try {
    bytes = Buffer.from(base64, 'base64');
  } catch {
    fail('undecodable image');
  }
  if (bytes.length === 0 || bytes.length > MAX_ESSAY_IMAGE_BYTES) {
    fail('image exceeds the 5 MiB limit');
  }
  checkSignature(kind, bytes);
  const rule = ALLOWED[kind]!;
  return {
    filename,
    mime: rule.mime,
    ext: rule.ext,
    bytes,
    size: bytes.length,
  };
}
