export interface LinkColorPreset {
  id: string;
  label: string;
  hex: string;
}

/**
 * Curated mid-luminance palette designed to remain legible on both
 * Warm Light (#f6f4ef) and Warm Dark (#151412) diagram canvases.
 */
export const LINK_COLOR_PRESETS: readonly LinkColorPreset[] = [
  { id: 'crimson', label: 'Crimson', hex: '#c93b2b' },
  { id: 'amber', label: 'Rust Amber', hex: '#c26d1f' },
  { id: 'ochre', label: 'Ochre Gold', hex: '#a87e14' },
  { id: 'forest', label: 'Forest Green', hex: '#2d8649' },
  { id: 'teal', label: 'Teal', hex: '#1d7f7a' },
  { id: 'cobalt', label: 'Cobalt Blue', hex: '#2b6cb0' },
  { id: 'plum', label: 'Plum Violet', hex: '#7e49b8' },
  { id: 'slate', label: 'Warm Slate', hex: '#6e685f' },
] as const;

/**
 * Normalizes a CSS hex color string (`#rgb` or `#rrggbb`) to lowercase `#rrggbb`.
 * Returns null for empty, nullish, or invalid values.
 */
export function normalizeLinkColor(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return null;
}

/** Returns a deterministic 6-character hex slug suitable for SVG marker IDs. */
export function colorMarkerSlug(hex: string): string {
  const normalized = normalizeLinkColor(hex);
  return (normalized ?? hex).replace('#', '').toLowerCase();
}
