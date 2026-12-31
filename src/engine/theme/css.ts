import { cleanFont, luminance, normalizeHex, validateTheme, type ColorKey, type ThemeSpec } from './model';

export const MAX_CSS_THEME_BYTES = 200_000;

export interface SavedCssTheme {
    id: string;
    name: string;
    css: string;
}

export interface ParsedCssTheme {
    spec: ThemeSpec;
    css: string;
}

const clampByte = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
const hexByte = (value: number) => clampByte(value).toString(16).padStart(2, '0');
const rgbHex = (r: number, g: number, b: number) => `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;

const parseChannel = (raw: string | undefined): number | null => {
    if (!raw) return null;
    const value = raw.trim();
    if (!value) return null;
    if (value.endsWith('%')) {
        const n = Number(value.slice(0, -1));
        return Number.isFinite(n) ? (n / 100) * 255 : null;
    }
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
};

const parseHue = (raw: string | undefined): number | null => {
    if (!raw) return null;
    const match = /^(-?\d*\.?\d+)(deg|rad|grad|turn)?$/i.exec(raw.trim());
    if (!match) return null;
    const value = Number(match[1]);
    if (!Number.isFinite(value)) return null;
    switch (match[2]?.toLowerCase()) {
        case 'rad':
            return (value * 180) / Math.PI;
        case 'grad':
            return value * 0.9;
        case 'turn':
            return value * 360;
        default:
            return value;
    }
};

const parseFraction = (raw: string | undefined): number | null => {
    if (!raw) return null;
    const match = /^(-?\d*\.?\d+)(%)?$/.exec(raw.trim());
    if (!match) return null;
    const value = Number(match[1]);
    if (!Number.isFinite(value)) return null;
    return match[2] ? value / 100 : value;
};

const hslToHex = (hue: number, saturation: number, lightness: number): string => {
    const h = ((((hue % 360) + 360) % 360) / 360) * 1;
    const s = Math.min(1, Math.max(0, saturation));
    const l = Math.min(1, Math.max(0, lightness));
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const channel = (t: number) => {
        let x = t;
        if (x < 0) x += 1;
        if (x > 1) x -= 1;
        if (x < 1 / 6) return p + (q - p) * 6 * x;
        if (x < 1 / 2) return q;
        if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
        return p;
    };
    return rgbHex(channel(h + 1 / 3) * 255, channel(h) * 255, channel(h - 1 / 3) * 255);
};

export const parseCssColor = (raw: string): string | null => {
    if (typeof raw !== 'string') return null;
    const value = raw
        .trim()
        .replace(/\s*!important\s*$/i, '')
        .trim();
    if (!value) return null;
    const hex = normalizeHex(value);
    if (hex) return hex;
    const hex8 = /^#([0-9a-f]{8})$/i.exec(value);
    if (hex8?.[1]) return normalizeHex(`#${hex8[1].slice(0, 6)}`);

    const rgb = /^rgba?\(\s*([^)]+)\)$/i.exec(value);
    if (rgb?.[1]) {
        const parts = rgb[1].replace(/[/,]/g, ' ').trim().split(/\s+/).filter(Boolean);
        if (parts.length < 3) return null;
        const r = parseChannel(parts[0]);
        const g = parseChannel(parts[1]);
        const b = parseChannel(parts[2]);
        if (r === null || g === null || b === null) return null;
        return rgbHex(r, g, b);
    }

    const hsl = /^hsla?\(\s*([^)]+)\)$/i.exec(value);
    if (hsl?.[1]) {
        const parts = hsl[1].replace(/[/,]/g, ' ').trim().split(/\s+/).filter(Boolean);
        if (parts.length < 3) return null;
        const hue = parseHue(parts[0]);
        const saturation = parseFraction(parts[1]);
        const lightness = parseFraction(parts[2]);
        if (hue === null || saturation === null || lightness === null) return null;
        return hslToHex(hue, saturation, lightness);
    }
    return null;
};

export const resolveCssColor = (raw: string): string | null => {
    if (typeof raw !== 'string' || /var\(/i.test(raw)) return null;
    const parsed = parseCssColor(raw);
    if (parsed) return parsed;
    if (typeof document === 'undefined' || !document.body) return null;
    const probe = document.createElement('span');
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    probe.style.color = raw.trim();
    if (!probe.style.color) return null;
    document.body.appendChild(probe);
    const computed = getComputedStyle(probe).color;
    probe.remove();
    return parseCssColor(computed);
};

const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

export const parseCssVariables = (css: string): Record<string, string> => {
    const vars: Record<string, string> = {};
    for (const match of stripComments(css).matchAll(/(--[A-Za-z0-9_-]+)\s*:\s*([^;{}]+)/g)) {
        const name = match[1];
        const raw = match[2];
        if (!name || !raw) continue;
        const value = raw.replace(/\s*!important\s*$/i, '').trim();
        if (value) vars[name] = value;
    }
    return vars;
};

const getVar = (vars: Record<string, string>, name: string): string | undefined => {
    if (vars[name]) return vars[name];
    const lower = name.toLowerCase();
    const found = Object.keys(vars).find((key) => key.toLowerCase() === lower);
    return found ? vars[found] : undefined;
};

const firstFont = (value: string | undefined): string => {
    if (!value) return '';
    const first = value.split(',')[0]?.trim() ?? '';
    return cleanFont(first.replace(/^['"]|['"]$/g, ''));
};

const parseRadius = (value: string | undefined): number | undefined => {
    if (!value) return undefined;
    const match = /^(-?\d*\.?\d+)\s*(px|rem|em)?$/i.exec(value.trim());
    if (!match) return undefined;
    const n = Number(match[1]);
    if (!Number.isFinite(n)) return undefined;
    const unit = match[2]?.toLowerCase();
    const px = unit === 'rem' || unit === 'em' ? n * 16 : n;
    return Math.round(Math.min(2.5, Math.max(0, px / 8)) * 100) / 100;
};

const fileNameOf = (input: string): string => {
    const base = input
        .replace(/^.*[\\/]/, '')
        .replace(/\.css$/i, '')
        .trim();
    return base || 'CSS theme';
};

export const parseCssTheme = (
    input: string,
    fileName: string,
    resolveColor: (value: string) => string | null = resolveCssColor
): ParsedCssTheme | null => {
    if (typeof input !== 'string') return null;
    const css = input.replace(/^\uFEFF/, '').trim();
    if (!css) return null;
    if (/<\s*(?:script|html|style)\b/i.test(css)) return null;
    if (!/[{}]/.test(css)) return null;

    const vars = parseCssVariables(css);
    const raw = (name: string) => getVar(vars, name);
    const color = (...names: string[]): string | undefined => {
        for (const name of names) {
            const value = raw(name);
            if (!value) continue;
            const parsed = resolveColor(value);
            if (parsed) return parsed;
        }
        return undefined;
    };

    const background = color('--background', '--color-bg');
    const colors: Partial<Record<ColorKey, string>> = {};
    const set = (key: ColorKey, value: string | undefined) => {
        if (value) colors[key] = value;
    };
    const triplet = (value: string | undefined): string | undefined => {
        if (!value) return undefined;
        const parts = value.replace(/,/g, ' ').trim().split(/\s+/);
        if (parts.length < 3) return undefined;
        const [r, g, b] = parts.map((part) => Number(part));
        if (r === undefined || g === undefined || b === undefined) return undefined;
        if (![r, g, b].every(Number.isFinite)) return undefined;
        return rgbHex(r, g, b);
    };
    set('background', background);
    set('text', color('--foreground', '--card-foreground', '--color-fg'));
    set('surface', color('--card', '--color-surface'));
    set('surface2', color('--secondary', '--color-surface-2'));
    set('surface3', color('--muted', '--color-surface-3'));
    set('border', color('--border', '--color-border'));
    set('muted', color('--muted-foreground', '--color-muted'));
    set(
        'accent',
        color('--primary', '--highlight', '--color-primary') ?? triplet(raw('--accent-rgb') ?? raw('--highlight-rgb'))
    );
    set('onAccent', color('--primary-foreground', '--color-on-primary', '--custom-on-primary'));
    set('danger', color('--danger', '--destructive', '--color-danger'));

    const scheme = background
        ? luminance(background) > 0.4
            ? 'light'
            : 'dark'
        : /color-scheme\s*:\s*light\b/i.test(css)
          ? 'light'
          : 'dark';
    const radius = parseRadius(raw('--radius'));
    const font = firstFont(raw('--font-family'));

    const spec = validateTheme({
        name: fileNameOf(fileName),
        scheme,
        colors,
        ...(font ? { fonts: { body: font } } : {}),
        ...(radius !== undefined ? { scale: { radius } } : {}),
    });
    return { spec, css };
};

export const normalizeSavedCssThemes = (input: unknown): SavedCssTheme[] => {
    if (!Array.isArray(input)) return [];
    const themes: SavedCssTheme[] = [];
    const seen = new Set<string>();
    for (const raw of input) {
        if (!raw || typeof raw !== 'object') continue;
        const record = raw as Record<string, unknown>;
        const css = typeof record.css === 'string' ? record.css.slice(0, MAX_CSS_THEME_BYTES).trim() : '';
        if (!css) continue;
        const name =
            typeof record.name === 'string' && record.name.trim()
                ? record.name.replace(/[<>]/g, '').trim().slice(0, 40)
                : 'CSS theme';
        const id =
            typeof record.id === 'string' && record.id.trim()
                ? record.id.trim().slice(0, 80)
                : `css-${themes.length}-${name.toLowerCase().replace(/\s+/g, '-')}`;
        if (seen.has(id)) continue;
        seen.add(id);
        themes.push({ id, name, css });
        if (themes.length >= 50) break;
    }
    return themes;
};

export const CSS_THEME_ALIASES = `:root {
    --background: var(--color-bg);
    --foreground: var(--color-fg);
    --card: var(--color-surface);
    --card-foreground: var(--color-fg);
    --border: var(--color-border);
    --primary: var(--color-primary);
    --primary-foreground: var(--color-on-primary);
    --secondary: var(--color-surface-2);
    --secondary-foreground: var(--color-fg);
    --muted: var(--color-surface-3);
    --muted-foreground: var(--color-muted);
    --highlight: var(--color-primary);
    --highlight-rgb: var(--accent-rgb);
    --ring: var(--color-primary);
    --font-family: var(--theme-font, var(--font-sans));
    --radius: calc(8px * var(--theme-radius, 1));
}`;

export const cssThemeStylesheet = (css: string): string => `${CSS_THEME_ALIASES}\n${css}`;
