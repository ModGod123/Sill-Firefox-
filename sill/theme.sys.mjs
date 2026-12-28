// From src/shared/theme.ts in the Electron version. Theme files have to keep working in both.
const base = {
  transparency: 0, blur: 24, radius: 12, spacing: 8, font: 'Hanken Grotesk', fontSize: 13, iconSize: 17,
  speed: 1, density: 'regular', borderWidth: 1, shadow: 40, image: '', imageDim: 30, builtin: true
}
export const THEMES = [
  { ...base, id: 'daybreak', name: 'Daybreak', base: 'light', desk: '#d9e3e6', surface: '#fafcfc', accent: '#0e7480', text: '#17242b', text2: '#566870', border: '#b9c8cd' },
  { ...base, id: 'nightfall', name: 'Nightfall', base: 'dark', desk: '#19242b', surface: '#26343d', accent: '#5cc1cc', text: '#e6eef1', text2: '#9db0b9', border: '#3a4b55' },
  { ...base, id: 'linen', name: 'Linen closet', base: 'light', desk: '#e3e0ec', surface: '#fdfcff', accent: '#5b4b9a', text: '#231f33', text2: '#655f7a', border: '#c9c4d8' },
  { ...base, id: 'orchard', name: 'Orchard', base: 'light', desk: '#d6e2cf', surface: '#fbfdf8', accent: '#3f6f2a', text: '#1d2918', text2: '#5a6a52', border: '#b8c9ae' },
  { ...base, id: 'claret', name: 'Claret', base: 'dark', desk: '#2b1a22', surface: '#3c2630', accent: '#f08fa8', text: '#f6e9ee', text2: '#c2a3af', border: '#573a47' },
  { ...base, id: 'harbor', name: 'Harbor', base: 'dark', desk: '#142036', surface: '#1f2f4a', accent: '#f2b84b', text: '#e8eefa', text2: '#9fb0cd', border: '#33466a' },
  { ...base, id: 'graphite', name: 'Graphite', base: 'dark', desk: '#232323', surface: '#323232', accent: '#d4d4d4', text: '#f1f1f1', text2: '#acacac', border: '#484848', radius: 8 }
]
export const FONTS = ['Hanken Grotesk', 'System', 'Segoe UI', 'Inter', 'Arial', 'Verdana', 'Georgia', 'Cascadia Code']
export const PRIVATE_THEME = { ...base, id: 'private', name: 'Private', base: 'dark', desk: '#241f3a', surface: '#342d52', accent: '#b9a5ff', text: '#efeafc', text2: '#aea3d0', border: '#4c4372' }
function rgb(hex)                           {
  let h = hex.replace('#', ''); if (h.length === 3) h = [...h].map((c) => c + c).join('')
  const n = parseInt(h.slice(0, 6), 16); return Number.isNaN(n) ? [128, 128, 128] : [n >> 16, (n >> 8) & 255, n & 255]
}
const lum = (hex) => { const [r, g, b] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
export const rgba = (hex, a) => `rgba(${rgb(hex).join(',')},${a})`
const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)
const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d)
/** Accept a theme from a file or older version, repairing anything missing or out of range. */
export function cleanTheme(t)        {
  const b = THEMES[t?.base === 'dark' ? 1 : 0]
  return {
    id: String(t?.id ?? ''), name: String(t?.name ?? 'Imported theme').slice(0, 60), base: b.base,
    desk: hex(t?.desk, b.desk), surface: hex(t?.surface, b.surface), accent: hex(t?.accent, b.accent), text: hex(t?.text, b.text), text2: hex(t?.text2, b.text2), border: hex(t?.border, b.border),
    transparency: num(t?.transparency, 0, 80, 0), blur: num(t?.blur, 0, 60, 24), radius: num(t?.radius, 0, 28, 12), spacing: num(t?.spacing, 0, 20, 8),
    font: String(t?.font ?? b.font).replace(/["\\;{}<>]/g, '').slice(0, 60), fontSize: num(t?.fontSize, 11, 18, 13), iconSize: num(t?.iconSize, 13, 24, 17),
    speed: num(t?.speed, 0, 3, 1), density: ['compact', 'regular', 'roomy'].includes(t?.density) ? t.density : 'regular',
    borderWidth: num(t?.borderWidth, 0, 3, 1), shadow: num(t?.shadow, 0, 100, 40),
    image: typeof t?.image === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(t.image) ? t.image : '', imageDim: num(t?.imageDim, 0, 90, 30)
  }
}
/** Judged by the page color itself, because a dark theme can be recolored into a light one. */
export const looksDark = (t) => contrast(t.surface, '#ffffff') > contrast(t.surface, '#000000')
export function themeVars(t, o = {})                         {
  const row = { compact: 34, regular: 40, roomy: 48 }[t.density]
  const dark = looksDark(t)
  const text = o.highContrast ? (dark ? '#ffffff' : '#000000') : t.text
  const accent = o.tint || t.accent
  const s = t.shadow / 100
  return {
    '--desk': t.desk, '--desk-alpha': String(1 - t.transparency / 100),
    '--surface': t.surface, '--accent': accent, '--on-accent': contrast(accent, '#ffffff') >= 3.6 ? '#ffffff' : '#10181c',
    '--text': text, '--text2': o.highContrast ? text : t.text2, '--border': o.highContrast ? text : t.border,
    '--hover': rgba(text, 0.08), '--press': rgba(text, 0.14), '--tint': rgba(accent, dark ? 0.24 : 0.15), '--field': dark ? rgba('#000000', 0.22) : rgba('#ffffff', 0.62),
    '--blur': `${t.blur}px`, '--radius': `${t.radius}px`, '--radius-s': `${Math.round(t.radius * 0.68)}px`, '--gap': `${t.spacing}px`,
    '--font': t.font === 'System' ? 'system-ui, sans-serif' : `"${t.font}", "Segoe UI", system-ui, sans-serif`,
    '--fs': `${t.fontSize}px`, '--icon': `${t.iconSize}px`, '--row': `${row}px`, '--bw': `${o.highContrast ? Math.max(1, t.borderWidth) : t.borderWidth}px`,
    '--speed': o.reduceMotion || t.speed === 0 ? '0ms' : `${Math.round(150 / t.speed)}ms`,
    '--shadow-page': `0 1px 3px ${rgba('#0a1418', 0.5 * s)}, 0 4px 18px ${rgba('#0a1418', 0.3 * s)}`,
    '--shadow-pop': `0 0 0 1px ${rgba(text, 0.08)}, 0 12px 40px ${rgba('#0a1418', 0.22 + 0.5 * s)}`,
    '--danger': dark ? '#ff8a80' : '#b3261e', '--warn': dark ? '#f0c060' : '#8a5a00', '--ok': dark ? '#7ccf97' : '#1f7a43',
    'color-scheme': dark ? 'dark' : 'light'
  }
}
