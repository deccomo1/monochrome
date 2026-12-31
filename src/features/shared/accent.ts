import { useEffect } from 'react';
import { create } from 'zustand';
import { useResolvedTheme } from '@/features/theme/theme';
import { accentFor, vibrantColor, vibrantPalette, type Rgb, type VibrantPalette } from '@/lib/vibrant';
import { useCovers } from '@/stores/customCovers';
import { usePlayer } from '@/stores/player';
import { useSetting } from '@/stores/settings';

const SAMPLE_SIZE = 96;
const COVER_SAMPLE_SIZE = 160;

const usePageAccentStore = create<{ src: string | null }>(() => ({ src: null }));

export const usePageAccent = (src: string | null | undefined): void => {
    useEffect(() => {
        if (!src) return;
        usePageAccentStore.setState({ src });
        return () => {
            if (usePageAccentStore.getState().src === src) usePageAccentStore.setState({ src: null });
        };
    }, [src]);
};

const pixelCache = new Map<string, Promise<Uint8ClampedArray | null>>();

const loadImage = (src: string, cors: boolean): Promise<HTMLImageElement | null> =>
    new Promise((resolve) => {
        const image = new Image();
        if (cors) image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = () => resolve(null);
        image.src = src;
    });

const samplePixels = (src: string): Promise<Uint8ClampedArray | null> => {
    const cached = pixelCache.get(src);
    if (cached) return cached;
    const result = (async () => {
        let image: HTMLImageElement | null = null;
        let objectUrl: string | null = null;
        try {
            // Fetch into a blob first: plain <img> tags can populate the HTTP cache
            // without CORS metadata, which makes a later crossOrigin image fail even
            // when the CDN sends Access-Control-Allow-Origin.
            try {
                const response = await fetch(src, { mode: 'cors', credentials: 'omit', cache: 'no-store' });
                if (response.ok) {
                    objectUrl = URL.createObjectURL(await response.blob());
                    image = await loadImage(objectUrl, false);
                }
            } catch {
                // Fall back to a direct CORS image request (same-origin/data URLs).
            }
            if (!image) image = await loadImage(src, true);
            if (!image) return null;
            const scale = Math.min(1, SAMPLE_SIZE / Math.max(image.naturalWidth, image.naturalHeight));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.floor(image.naturalWidth * scale));
            canvas.height = Math.max(1, Math.floor(image.naturalHeight * scale));
            const context = canvas.getContext('2d', { willReadFrequently: true });
            if (!context) return null;
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            try {
                return context.getImageData(0, 0, canvas.width, canvas.height).data;
            } catch {
                return null;
            }
        } finally {
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        }
    })().catch(() => null);
    pixelCache.set(src, result);
    return result;
};

const sample = (src: string): Promise<Rgb | null> =>
    samplePixels(src).then((pixels) => (pixels ? vibrantColor(pixels) : null));

const samplePalette = (src: string): Promise<VibrantPalette | null> =>
    samplePixels(src).then((pixels) => (pixels ? vibrantPalette(pixels) : null));

const apply = (color: Rgb | null, light: boolean) => {
    const root = document.documentElement.style;
    if (!color) {
        root.removeProperty('--accent-rgb');
        root.removeProperty('--color-on-primary');
        return;
    }
    const { accent, onAccent } = accentFor(color, light);
    root.setProperty('--accent-rgb', accent.join(' '));
    root.setProperty('--color-on-primary', onAccent);
};

const applyCoverPalette = (palette: VibrantPalette | null, light: boolean) => {
    const root = document.documentElement.style;
    if (!palette) {
        root.removeProperty('--cover-accent-rgb');
        root.removeProperty('--cover-accent-2-rgb');
        root.removeProperty('--cover-on-accent');
        return;
    }
    const primary = accentFor(palette.accent, light);
    const secondary = accentFor(palette.secondary, light);
    root.setProperty('--cover-accent-rgb', primary.accent.join(' '));
    root.setProperty('--cover-accent-2-rgb', secondary.accent.join(' '));
    root.setProperty('--cover-on-accent', primary.onAccent);
};

const applyCoverArt = (src: string | null) => {
    const root = document.documentElement;
    if (!src) {
        root.style.removeProperty('--cover-art-url');
        root.removeAttribute('data-cover-backdrop');
        return;
    }
    const escaped = src.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, '');
    root.style.setProperty('--cover-art-url', `url("${escaped}")`);
    root.setAttribute('data-cover-backdrop', '');
};

export const useAccentSync = (): void => {
    const enabled = useSetting('dynamicColor');
    const page = usePageAccentStore((state) => state.src);
    const track = usePlayer((state) => state.track);
    const cover = useCovers().track(track, COVER_SAMPLE_SIZE);
    const { light, theme } = useResolvedTheme();
    const src = enabled && theme !== 'custom' ? (page ?? cover) : null;

    useEffect(() => {
        if (!src) return apply(null, light);
        let current = true;
        void sample(src).then((color) => current && apply(color, light));
        return () => {
            current = false;
        };
    }, [src, light]);
};

export const useCoverPaletteSync = (): void => {
    const enabled = useSetting('dynamicColor');
    const track = usePlayer((state) => state.track);
    const cover = useCovers().track(track, COVER_SAMPLE_SIZE);
    const { light } = useResolvedTheme();

    useEffect(() => {
        applyCoverArt(enabled ? cover : null);
        if (!enabled || !cover) {
            applyCoverPalette(null, light);
            return;
        }
        let current = true;
        void samplePalette(cover).then((palette) => current && applyCoverPalette(palette, light));
        return () => {
            current = false;
        };
    }, [enabled, cover, light]);
};
