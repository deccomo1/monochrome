import { describe, expect, test } from 'vitest';
import { accentFor, vibrantColor, vibrantPalette } from './vibrant';

const pixels = (...colors: [number, number, number, number][]) => colors.flat();

describe('vibrantColor', () => {
    test('prefers the most saturated mid-lightness pixel', () => {
        expect(vibrantColor(pixels([128, 128, 128, 255], [200, 60, 60, 255], [230, 20, 20, 255]))).toEqual([
            230, 20, 20,
        ]);
    });

    test('falls back to non-extreme pixels and skips transparent ones', () => {
        expect(vibrantColor(pixels([255, 0, 0, 0], [90, 90, 90, 255]))).toEqual([90, 90, 90]);
        expect(vibrantColor(pixels([0, 0, 0, 255], [255, 255, 255, 255]))).toBeNull();
    });
});

const hue = ([r, g, b]: readonly number[]) => {
    const [rn, gn, bn] = [(r ?? 0) / 255, (g ?? 0) / 255, (b ?? 0) / 255];
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    if (!d) return 0;
    const h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0) : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
    return h * 60;
};

describe('vibrantPalette', () => {
    test('picks a secondary color with a distinct hue when the art has one', () => {
        const palette = vibrantPalette(
            pixels([220, 40, 60, 255], [220, 40, 60, 255], [40, 120, 230, 255], [128, 128, 128, 255])
        );
        expect(palette).not.toBeNull();
        const distance = Math.abs(hue(palette!.accent) - hue(palette!.secondary));
        expect(Math.min(distance, 360 - distance)).toBeGreaterThanOrEqual(45);
    });

    test('falls back to a tonal variation for monochrome art and skips transparent pixels', () => {
        const palette = vibrantPalette(pixels([120, 120, 120, 255], [180, 180, 180, 255], [255, 0, 0, 0]));
        expect(palette).not.toBeNull();
        expect(palette!.secondary).not.toEqual(palette!.accent);
        expect(vibrantPalette(pixels([0, 0, 0, 255], [255, 255, 255, 255]))).toBeNull();
    });
});

const luma = ([r, g, b]: readonly number[]) => ((r ?? 0) * 299 + (g ?? 0) * 587 + (b ?? 0) * 114) / 1000;

describe('accentFor', () => {
    test('lightens dark colors on dark themes and picks a readable foreground', () => {
        const { accent, onAccent } = accentFor([20, 10, 60], false);
        expect(luma(accent)).toBeGreaterThanOrEqual(80);
        expect(onAccent).toBe('#fff');
        expect(accentFor([250, 220, 120], false).onAccent).toBe('#000');
    });

    test('darkens bright colors on light themes', () => {
        const { accent, onAccent } = accentFor([250, 220, 120], true);
        expect(luma(accent)).toBeLessThanOrEqual(130);
        expect(onAccent).toBe('#fff');
    });
});
