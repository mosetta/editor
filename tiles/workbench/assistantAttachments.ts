// Validation, reading, and optional compression for Assistant composer attachments (images & text files).
import type { TResolvedLanguage } from './workbenchLanguage';

export const MAX_ATTACHMENTS = 4;
export const MAX_IMAGE_RAW_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_TARGET_BYTES = 1.5 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 1600;
export const MAX_TEXT_BYTES = 250 * 1024;

export const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_TEXT_EXTS = new Set([
  'md', 'markdown', 'txt', 'json', 'csv', 'tsv', 'xml', 'yaml', 'yml',
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'css', 'scss', 'html', 'htm',
  'svg', 'sql', 'py', 'go', 'rs', 'sh', 'toml', 'ini', 'env', 'log',
]);

export const ASSISTANT_FILE_ACCEPT = [
  'image/png',
  'image/jpeg',
  'image/webp',
  '.md', '.txt', '.json', '.csv', '.ts', '.tsx', '.js', '.jsx', '.css', '.html', '.xml', '.yaml', '.yml', '.sql', '.py',
].join(',');

export interface IComposerImageAttachment {
  readonly id: string;
  readonly kind: 'image';
  readonly name: string;
  readonly mediaType: 'image/png' | 'image/jpeg' | 'image/webp';
  readonly size: number;
  readonly dataUrl: string;
}

export interface IComposerTextAttachment {
  readonly id: string;
  readonly kind: 'text';
  readonly name: string;
  readonly mediaType: string;
  readonly size: number;
  readonly content: string;
}

export type TComposerAttachment = IComposerImageAttachment | IComposerTextAttachment;

export interface IChatAttachmentBadge {
  readonly kind: 'image' | 'text';
  readonly name: string;
  readonly size: number;
  readonly previewUrl?: string;
}

export type TWireAttachment
  = | { readonly kind: 'image'; readonly name: string; readonly mediaType: 'image/png' | 'image/jpeg' | 'image/webp'; readonly dataUrl: string }
    | { readonly kind: 'text'; readonly name: string; readonly mediaType: string; readonly size: number; readonly content: string };

export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function classifyAttachmentFile(file: { readonly name: string; readonly type: string }): 'image' | 'text' | null {
  const mime = file.type.split(';')[0].trim().toLowerCase();
  if (ALLOWED_IMAGE_TYPES.has(mime)) return 'image';
  if (mime.startsWith('text/') || mime === 'application/json' || mime === 'application/xml' || mime === 'application/javascript') {
    return 'text';
  }
  const ext = extensionOf(file.name);
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp') return 'image';
  if (ext && ALLOWED_TEXT_EXTS.has(ext)) return 'text';
  return null;
}

function normalizeImageMime(file: { readonly name: string; readonly type: string }): 'image/png' | 'image/jpeg' | 'image/webp' {
  const mime = file.type.split(';')[0].trim().toLowerCase();
  if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp') return mime;
  const ext = extensionOf(file.name);
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });
}

function readAsText(file: Blob): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read text file'));
    reader.readAsText(file);
  });
}

async function maybeCompressImage(
  file: File,
  rawDataUrl: string,
  mediaType: 'image/png' | 'image/jpeg' | 'image/webp',
): Promise<{ readonly dataUrl: string; readonly mediaType: 'image/png' | 'image/jpeg' | 'image/webp'; readonly size: number }> {
  if (file.size <= MAX_IMAGE_TARGET_BYTES || typeof document === 'undefined' || typeof Image === 'undefined') {
    return { dataUrl: rawDataUrl, mediaType, size: file.size };
  }
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('image decode failed'));
      el.src = rawDataUrl;
    });
    const ratio = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * ratio));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { dataUrl: rawDataUrl, mediaType, size: file.size };
    ctx.drawImage(img, 0, 0, width, height);
    const outMime = mediaType === 'image/png' ? 'image/webp' : mediaType;
    const compressed = canvas.toDataURL(outMime, 0.84);
    if (compressed.startsWith(`data:${outMime};base64,`) && compressed.length < rawDataUrl.length) {
      return { dataUrl: compressed, mediaType: outMime, size: Math.round((compressed.length * 3) / 4) };
    }
  } catch {
    // fallback: keep original dataUrl when canvas compression is unavailable
  }
  return { dataUrl: rawDataUrl, mediaType, size: file.size };
}

export async function prepareAttachments(
  files: readonly File[],
  existingCount: number,
  lang: TResolvedLanguage,
): Promise<{ readonly added: readonly TComposerAttachment[]; readonly error: string | null }> {
  const added: TComposerAttachment[] = [];
  let error: string | null = null;
  const slots = Math.max(0, MAX_ATTACHMENTS - existingCount);
  if (files.length > slots) {
    error = lang === 'ru'
      ? `Можно прикрепить не более ${MAX_ATTACHMENTS} файлов за сообщение.`
      : `You can attach at most ${MAX_ATTACHMENTS} files per message.`;
  }

  for (const file of files.slice(0, slots)) {
    const kind = classifyAttachmentFile(file);
    if (!kind) {
      error = lang === 'ru'
        ? `Файл «${file.name}» не поддерживается. Разрешены PNG, JPEG, WebP и текстовые документы.`
        : `“${file.name}” is not supported. Use PNG, JPEG, WebP, or text/code files.`;
      continue;
    }
    if (kind === 'image') {
      if (file.size > MAX_IMAGE_RAW_BYTES) {
        error = lang === 'ru'
          ? `Изображение «${file.name}» больше 10 МБ.`
          : `Image “${file.name}” exceeds the 10 MB limit.`;
        continue;
      }
      const mediaType = normalizeImageMime(file);
      const rawDataUrl = await readAsDataUrl(file);
      const finalImg = await maybeCompressImage(file, rawDataUrl, mediaType);
      added.push({
        id: `att_${crypto.randomUUID()}`,
        kind: 'image',
        name: file.name || 'pasted-image.png',
        mediaType: finalImg.mediaType,
        size: finalImg.size,
        dataUrl: finalImg.dataUrl,
      });
    } else {
      if (file.size > MAX_TEXT_BYTES) {
        error = lang === 'ru'
          ? `Текстовый файл «${file.name}» больше 250 КБ.`
          : `Text file “${file.name}” exceeds the 250 KB limit.`;
        continue;
      }
      const content = await readAsText(file);
      added.push({
        id: `att_${crypto.randomUUID()}`,
        kind: 'text',
        name: file.name || 'document.txt',
        mediaType: file.type || 'text/plain',
        size: file.size,
        content,
      });
    }
  }
  return { added, error };
}

export function toWireAttachments(items: readonly TComposerAttachment[]): readonly TWireAttachment[] {
  return items.map((item) => (
    item.kind === 'image'
      ? { kind: 'image', name: item.name, mediaType: item.mediaType, dataUrl: item.dataUrl }
      : { kind: 'text', name: item.name, mediaType: item.mediaType, size: item.size, content: item.content }
  ));
}

export function toChatAttachmentBadges(items: readonly TComposerAttachment[]): readonly IChatAttachmentBadge[] {
  return items.map((item) => ({
    kind: item.kind,
    name: item.name,
    size: item.size,
    ...(item.kind === 'image' ? { previewUrl: item.dataUrl } : {}),
  }));
}
