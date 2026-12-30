const ALLOWED_WIDTHS = [120, 160, 240, 320, 480, 640, 960] as const;
export type OptimizedImageWidth = (typeof ALLOWED_WIDTHS)[number];

/**
 * Routes remote HTTP/HTTPS thumbnail and hover preview images through the Velox
 * image optimization path (/api/image-proxy) for resizing, modern WebP/AVIF
 * encoding, and shared caching. Leaves local, blob, and data URLs untouched.
 */
export function getOptimizedImageUrl(
  rawUrl: string | undefined | null,
  width: OptimizedImageWidth = 320
): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  if (
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('/api/image-proxy')
  ) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
      return trimmed;
    }
    return `/api/image-proxy?url=${encodeURIComponent(parsed.toString())}&w=${width}&f=auto`;
  } catch {
    return undefined;
  }
}
