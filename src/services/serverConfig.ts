function normalizeOrigin(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/\/+$/, '');
}

/**
 * Base URL of the separately hosted Node.js + Socket.IO multiplayer server.
 * Configured on Netlify via the `VITE_SERVER_URL` environment variable.
 * Intentionally stays empty when unset so same-origin hosts (local dev / Cloud Run)
 * work without ever falling back to localhost in production.
 */
export const SERVER_URL: string = normalizeOrigin(
  import.meta.env.VITE_SERVER_URL as string | undefined
);

export const HAS_EXTERNAL_SERVER = SERVER_URL.length > 0;

export function apiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return SERVER_URL ? `${SERVER_URL}${cleanPath}` : cleanPath;
}

export function isLoopbackServerUrl(url: string): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}
