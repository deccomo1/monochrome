import { describe, expect, test } from 'vitest';
import {
    CSS_THEME_ALIASES,
    MAX_CSS_THEME_BYTES,
    cssThemeStylesheet,
    normalizeSavedCssThemes,
    parseCssColor,
    parseCssTheme,
    parseCssVariables,
} from './css';

const guideCss = `/* Example theme from THEME_GUIDE.md */
:root {
    --background: #0a0a0a;
    --foreground: #ededed;
    --card: #1a1a1a;
    --card-foreground: #ededed;
    --border: #2a2a2a;
    --primary: #3b82f6;
    --primary-foreground: #ffffff;
    --secondary: #2a2a2a;
    --secondary-foreground: #ededed;
    --muted: #2a2a2a;
    --muted-foreground: #a0a0a0;
    --highlight: #3b82f6;
    --ring: #3b82f6;
    --radius: 0px;
    --font-family: 'Inter', sans-serif;
}`;

describe('CSS theme import', () => {
    test('maps THEME_GUIDE variables to a desktop ThemeSpec', () => {
        const parsed = parseCssTheme(guideCss, 'My Theme.css');
        expect(parsed).not.toBeNull();
        expect(parsed!.spec.name).toBe('My Theme');
        expect(parsed!.spec.scheme).toBe('dark');
        expect(parsed!.spec.colors.background).toBe('#0a0a0a');
        expect(parsed!.spec.colors.text).toBe('#ededed');
        expect(parsed!.spec.colors.surface).toBe('#1a1a1a');
        expect(parsed!.spec.colors.surface2).toBe('#2a2a2a');
        expect(parsed!.spec.colors.surface3).toBe('#2a2a2a');
        expect(parsed!.spec.colors.border).toBe('#2a2a2a');
        expect(parsed!.spec.colors.muted).toBe('#a0a0a0');
        expect(parsed!.spec.colors.accent).toBe('#3b82f6');
        expect(parsed!.spec.colors.onAccent).toBe('#ffffff');
        expect(parsed!.spec.scale.radius).toBe(0);
        expect(parsed!.spec.fonts.body).toBe('Inter');
        expect(parsed!.css).toContain('--background: #0a0a0a');
    });

    test('parses hex, rgb/rgba and hsl colors', () => {
        expect(parseCssColor('#abc')).toBe('#aabbcc');
        expect(parseCssColor('#3b82f6ff')).toBe('#3b82f6');
        expect(parseCssColor('rgb(59, 130, 246)')).toBe('#3b82f6');
        expect(parseCssColor('rgba(59 130 246 / 50%)')).toBe('#3b82f6');
        expect(parseCssColor('rgb(100%, 0%, 0%)')).toBe('#ff0000');
        expect(parseCssColor('hsl(0, 100%, 50%)')).toBe('#ff0000');
        expect(parseCssColor('hsl(217.2deg 91.2% 59.8%)')).toBe('#3b82f6');
        expect(parseCssColor('not a color')).toBeNull();
    });

    test('detects light themes, derives missing colors and parses radius units', () => {
        const parsed = parseCssTheme(
            ':root { --background: #ffffff; --foreground: #111111; --primary: hsl(0, 100%, 50%); --radius: 1rem; }',
            'Paper.css'
        );
        expect(parsed).not.toBeNull();
        expect(parsed!.spec.scheme).toBe('light');
        expect(parsed!.spec.colors.accent).toBe('#ff0000');
        expect(parsed!.spec.scale.radius).toBe(2);
        expect(parsed!.spec.colors.surface).toMatch(/^#[0-9a-f]{6}$/);
    });

    test('also accepts desktop v2 variable names and rgb triplets', () => {
        const parsed = parseCssTheme(
            ':root { --color-bg: #101010; --color-fg: #f0f0f0; --color-surface: #181818; --accent-rgb: 59 130 246; }',
            'v2.css'
        );
        expect(parsed).not.toBeNull();
        expect(parsed!.spec.colors.background).toBe('#101010');
        expect(parsed!.spec.colors.text).toBe('#f0f0f0');
        expect(parsed!.spec.colors.surface).toBe('#181818');
        expect(parsed!.spec.colors.accent).toBe('#3b82f6');
    });

    test('ignores commented-out variables and keeps the last declaration', () => {
        const css = `:root {
            /* --background: #ff0000; */
            --background: #111111;
            --background: #222222;
            --primary: rgb(10, 20, 30) !important;
        }`;
        expect(parseCssVariables(css)).toMatchObject({
            '--background': '#222222',
            '--primary': 'rgb(10, 20, 30)',
        });
        expect(parseCssTheme(css, 'x.css')!.spec.colors.background).toBe('#222222');
    });

    test('accepts rule-only CSS and rejects empty or non-CSS input', () => {
        const tweak = parseCssTheme('body { letter-spacing: 0.02em; }', 'tweak.css');
        expect(tweak).not.toBeNull();
        expect(tweak!.spec.name).toBe('tweak');
        expect(tweak!.css).toContain('letter-spacing');
        expect(parseCssTheme('', 'x.css')).toBeNull();
        expect(parseCssTheme('just some text', 'x.css')).toBeNull();
        expect(parseCssTheme('<script>alert(1)</script>', 'x.css')).toBeNull();
    });

    test('builds the v2 alias preamble before the imported CSS', () => {
        expect(CSS_THEME_ALIASES).toContain('--background: var(--color-bg)');
        expect(CSS_THEME_ALIASES).toContain('--primary: var(--color-primary)');
        expect(cssThemeStylesheet('body { color: var(--foreground); }')).toBe(
            `${CSS_THEME_ALIASES}\nbody { color: var(--foreground); }`
        );
    });

    test('normalizes saved CSS themes and caps their size', () => {
        const huge = 'a'.repeat(MAX_CSS_THEME_BYTES + 50);
        const saved = normalizeSavedCssThemes([
            null,
            { id: 'a', name: 'Night', css: ':root { --background: #000; }' },
            { id: 'a', name: 'Duplicate', css: ':root {}' },
            { name: 'No id', css: ':root {}' },
            { id: 'empty', name: 'Empty', css: '   ' },
            { id: 'big', name: 'Big', css: huge },
        ]);
        expect(saved.map((item) => item.name)).toEqual(['Night', 'No id', 'Big']);
        expect(saved[2]!.css).toHaveLength(MAX_CSS_THEME_BYTES);
        expect(normalizeSavedCssThemes('bad')).toEqual([]);
    });
});
