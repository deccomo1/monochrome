export type Rgb = readonly [number, number, number];

export interface VibrantPalette {
    accent: Rgb;
    secondary: Rgb;
}

const toHsl = ([r, g, b]: Rgb): [number, number, number] => {
    const [rn, gn, bn] = [r / 255, g / 255, b / 255];
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h: number;
    if (rn === max) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (gn === max) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    return [h * 60, s, l];
};

const fromHsl = ([h, s, l]: [number, number, number]): Rgb => {
    const hue = (((h % 360) + 360) % 360) / 360;
    const sat = Math.min(1, Math.max(0, s));
    const lig = Math.min(1, Math.max(0, l));
    const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
    const p = 2 * lig - q;
    const channel = (t: number) => {
        let x = t;
        if (x < 0) x += 1;
        if (x > 1) x -= 1;
        if (x < 1 / 6) return p + (q - p) * 6 * x;
        if (x < 1 / 2) return q;
        if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
        return p;
    };
    return [Math.round(channel(hue + 1 / 3) * 255), Math.round(channel(hue) * 255), Math.round(channel(hue - 1 / 3) * 255)];
};

const hueDistance = (a: number, b: number): number => {
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
};

const lightnessScore = (l: number) => 0.5 - Math.abs(l - 0.5);

const HUE_BINS = 24;

export const vibrantColor = (pixels: ArrayLike<number>): Rgb | null => {
    let strict: { rgb: Rgb; s: number; l: number } | null = null;
    let loose: { rgb: Rgb; s: number; l: number } | null = null;
    const better = (a: typeof strict, s: number, l: number) =>
        !a || s > a.s || (s === a.s && lightnessScore(l) > lightnessScore(a.l));
    for (let i = 0; i + 3 < pixels.length; i += 4) {
        if ((pixels[i + 3] ?? 0) < 125) continue;
        const rgb: Rgb = [pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0];
        const [, s, l] = toHsl(rgb);
        if (s >= 0.3 && l >= 0.3 && l <= 0.8) {
            if (better(strict, s, l)) strict = { rgb, s, l };
        } else if (l > 0.1 && l < 0.95 && better(loose, s, l)) {
            loose = { rgb, s, l };
        }
    }
    return (strict ?? loose)?.rgb ?? null;
};

const secondaryColour = (accent: Rgb, pixels: ArrayLike<number>): Rgb => {
    const bins = Array.from({ length: HUE_BINS }, () => ({ r: 0, g: 0, b: 0, weight: 0 }));
    for (let i = 0; i + 3 < pixels.length; i += 4) {
        if ((pixels[i + 3] ?? 0) < 125) continue;
        const rgb: Rgb = [pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0];
        const [h, s, l] = toHsl(rgb);
        if (s < 0.1 || l <= 0.08 || l >= 0.94) continue;
        const weight = s * (0.35 + lightnessScore(l) * 1.3);
        const bin = bins[Math.min(HUE_BINS - 1, Math.floor(h / (360 / HUE_BINS)))];
        if (!bin) continue;
        bin.r += rgb[0] * weight;
        bin.g += rgb[1] * weight;
        bin.b += rgb[2] * weight;
        bin.weight += weight;
    }
    const accentHue = toHsl(accent)[0];
    let best: { rgb: Rgb; score: number } | null = null;
    for (const bin of bins) {
        if (bin.weight <= 0) continue;
        const rgb: Rgb = [
            Math.round(bin.r / bin.weight),
            Math.round(bin.g / bin.weight),
            Math.round(bin.b / bin.weight),
        ];
        const distance = hueDistance(toHsl(rgb)[0], accentHue);
        if (distance < 45) continue;
        const score = bin.weight * (0.6 + distance / 180);
        if (!best || score > best.score) best = { rgb, score };
    }
    if (best) return best.rgb;
    const [h, s, l] = toHsl(accent);
    return fromHsl([h + (s > 0.15 ? 38 : 0), Math.min(1, s * 0.82), l < 0.55 ? l + 0.12 : l - 0.1]);
};

export const vibrantPalette = (pixels: ArrayLike<number>): VibrantPalette | null => {
    const accent = vibrantColor(pixels);
    if (!accent) return null;
    return { accent, secondary: secondaryColour(accent, pixels) };
};

const brightness = ([r, g, b]: Rgb) => (r * 299 + g * 587 + b * 114) / 1000;

export const accentFor = (color: Rgb, light: boolean): { accent: Rgb; onAccent: '#000' | '#fff' } => {
    const lighten = (channel: number) => Math.min(255, Math.max(channel + 1, Math.floor(channel * 1.15)));
    const darken = (channel: number) => Math.floor(channel * 0.87);
    let accent: Rgb = [Math.round(color[0]), Math.round(color[1]), Math.round(color[2])];
    if (light) {
        while (brightness(accent) > 130) accent = [darken(accent[0]), darken(accent[1]), darken(accent[2])];
    } else {
        while (brightness(accent) < 80 && accent.some((channel) => channel < 255)) {
            accent = [lighten(accent[0]), lighten(accent[1]), lighten(accent[2])];
        }
    }
    return { accent, onAccent: brightness(accent) > 128 ? '#000' : '#fff' };
};
