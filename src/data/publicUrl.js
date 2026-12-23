/** Resolves a public-folder path against Vite's base so GitHub Pages subpaths work. */
export function publicUrl(relPath) {
  const base = import.meta.env?.BASE_URL || './';
  const clean = String(relPath || '').replace(/^\.?\//, '');
  return `${base}${clean}`;
}
