/** Allowed browser `<input accept>` for Media Library uploads. */
export const MEDIA_UPLOAD_ACCEPT = [
  'image/*',
  'video/*',
  'audio/*',
  'application/pdf',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.odt',
  '.ods',
  '.odp',
  '.rtf',
].join(',');

const OFFICE_MIME = new Set([
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'application/rtf',
  'text/rtf',
]);

const OFFICE_EXT = new Set([
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'odt',
  'ods',
  'odp',
  'rtf',
]);

const MEDIA_EXT = new Set([
  // images
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'svg',
  'bmp',
  'tif',
  'tiff',
  'ico',
  'avif',
  // video
  'mp4',
  'webm',
  'mov',
  'avi',
  'mkv',
  'm4v',
  'ogv',
  // audio
  'mp3',
  'wav',
  'ogg',
  'flac',
  'aac',
  'm4a',
  'oga',
  // docs
  'pdf',
  ...OFFICE_EXT,
]);

function extensionOf(filename: string): string {
  const base = filename.trim().toLowerCase();
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot + 1) : '';
}

/** Images, video, audio, PDF, and common Office / ODF documents. */
export function isAllowedMediaUpload(file: Pick<File, 'name' | 'type'>): boolean {
  const mime = (file.type || '').toLowerCase().trim();
  if (
    mime.startsWith('image/') ||
    mime.startsWith('video/') ||
    mime.startsWith('audio/') ||
    mime === 'application/pdf' ||
    OFFICE_MIME.has(mime)
  ) {
    return true;
  }
  // Some browsers leave type empty for Office files — fall back to extension.
  return MEDIA_EXT.has(extensionOf(file.name));
}

export function filterAllowedMediaUploads(files: Iterable<File>): {
  accepted: File[];
  rejected: File[];
} {
  const accepted: File[] = [];
  const rejected: File[] = [];
  for (const file of files) {
    if (isAllowedMediaUpload(file)) {
      accepted.push(file);
    } else {
      rejected.push(file);
    }
  }
  return { accepted, rejected };
}
