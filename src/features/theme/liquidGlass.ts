/**
 * Size-aware liquid-glass refraction for CSS themes.
 *
 * A CSS theme opts elements in through `--liquid-glass-targets` (a selector
 * list on :root) and keeps a regular `backdrop-filter` fallback ending in a
 * same-document `url(#liquid-glass...)` reference. For every matched element
 * this runtime builds an exact-size displacement map from the element's
 * rounded-rectangle SDF and a Snell-refracted convex-squircle bevel, then
 * swaps the static filter reference for a generated per-element filter.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const STATIC_FILTER_REF = /url\((['"]?)#liquid-glass(?:-[a-z]+)?\1\)/i;
const MAX_MAP_DIM = 512;
const MIN_MAP_SHORT_SIDE = 32;
const LUT_STEPS = 256;
const IOR = 1.5;
const DEFAULT_THICKNESS_RATIO = 0.8;

const squircleHeight = (u: number): number => (1 - (1 - u) ** 4) ** 0.25;

interface Optics {
    /** Normalised ray shift across the bezel (0 at the border, 0 on the flat centre). */
    magnitude: Float32Array;
    /** Largest unnormalised lateral shift in CSS px. */
    maxShift: number;
}

/**
 * Snell-refracted convex-squircle bevel (Apple-style squircle edge profile).
 * Height rises from 0 at the border to the glass thickness over `bezel` px;
 * the sampled displacement is zero on the rim itself and peaks just inside it,
 * so the background wraps inside the contour instead of hitting the clip line.
 */
const opticsFor = (bezel: number, thickness: number): Optics => {
    const magnitude = new Float32Array(LUT_STEPS + 1);
    let maxShift = 0;
    const slopeStep = 1e-3;
    for (let i = 0; i <= LUT_STEPS; i++) {
        const u = i / LUT_STEPS;
        if (u >= 1) {
            magnitude[i] = 0;
            continue;
        }
        const height = squircleHeight(u);
        const a = Math.max(0, u - slopeStep);
        const b = Math.min(1, u + slopeStep);
        const slope = ((squircleHeight(b) - squircleHeight(a)) / (b - a)) * (thickness / bezel);
        const length = Math.hypot(1, slope);
        const sinIn = slope / length;
        const cosIn = 1 / length;
        const sinOut = sinIn / IOR;
        const cosOut = Math.sqrt(Math.max(0, 1 - sinOut * sinOut));
        const across = (cosOut - cosIn / IOR) * sinIn;
        const down = (sinIn * sinIn) / IOR + cosOut * cosIn;
        const shift = down > 0 ? (thickness * height * across) / down : 0;
        magnitude[i] = shift;
        maxShift = Math.max(maxShift, Math.abs(shift));
    }
    if (maxShift > 0) {
        for (let i = 0; i <= LUT_STEPS; i++) magnitude[i] = (magnitude[i] ?? 0) / maxShift;
    }
    return { magnitude, maxShift };
};

interface GlassGeometry {
    width: number;
    height: number;
    radii: [number, number, number, number];
    bezel: number;
    thickness: number;
    strength: number;
}

interface Managed {
    el: HTMLElement;
    filter: SVGFilterElement;
    image: SVGFEImageElement;
    displacement: SVGFEDisplacementMapElement;
    filterId: string;
    template: string;
    lastKey: string;
    lastFilter: string;
}

const mapCache = new Map<string, { url: string; maxShift: number }>();
let filterCounter = 0;

const num = (value: string): number | null => {
    const n = Number.parseFloat(value);
    return Number.isFinite(n) ? n : null;
};

const resolveRadius = (value: string, width: number, height: number): number => {
    const raw = value.trim();
    const n = num(raw);
    if (n === null) return 0;
    return raw.endsWith('%') ? (n / 100) * Math.min(width, height) : n;
};

const buildMap = (geometry: GlassGeometry): { url: string; maxShift: number } => {
    const { width, height, radii, bezel, thickness } = geometry;
    const optics = opticsFor(bezel, thickness);
    const scale = Math.min(
        1,
        Math.max(MAX_MAP_DIM / Math.max(width, height), MIN_MAP_SHORT_SIDE / Math.min(width, height))
    );
    const mw = Math.max(1, Math.round(width * scale));
    const mh = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = mw;
    canvas.height = mh;
    const context = canvas.getContext('2d');
    if (!context) return { url: '', maxShift: 0 };
    const image = context.createImageData(mw, mh);
    const data = image.data;
    const halfW = width / 2;
    const halfH = height / 2;
    const [tl, tr, br, bl] = radii;

    for (let y = 0; y < mh; y++) {
        const py = (y + 0.5) / scale - halfH;
        const signY = py >= 0 ? 1 : -1;
        const absY = Math.abs(py);
        for (let x = 0; x < mw; x++) {
            const px = (x + 0.5) / scale - halfW;
            const signX = px >= 0 ? 1 : -1;
            const radius = px >= 0 ? (py >= 0 ? br : tr) : py >= 0 ? bl : tl;
            const qx = Math.abs(px) - (halfW - radius);
            const qy = absY - (halfH - radius);
            let distance: number;
            let nx = 0;
            let ny = 0;
            if (qx > 0 && qy > 0) {
                const length = Math.hypot(qx, qy);
                distance = length - radius;
                if (length > 0) {
                    nx = (signX * qx) / length;
                    ny = (signY * qy) / length;
                }
            } else if (qx > qy) {
                distance = qx - radius;
                nx = signX;
            } else {
                distance = qy - radius;
                ny = signY;
            }

            const index = (y * mw + x) * 4;
            data[index + 2] = 128;
            data[index + 3] = 255;
            const depth = -distance;
            if (depth > 0 && depth < bezel) {
                const lutIndex = Math.min(LUT_STEPS, Math.max(0, Math.round((depth / bezel) * LUT_STEPS)));
                const magnitude = optics.magnitude[lutIndex] ?? 0;
                // Inward sampling toward the centre produces Apple's rim magnification.
                data[index] = Math.round((0.5 - nx * magnitude * 0.5) * 255);
                data[index + 1] = Math.round((0.5 - ny * magnitude * 0.5) * 255);
            } else {
                data[index] = 128;
                data[index + 1] = 128;
            }
        }
    }
    context.putImageData(image, 0, 0);
    return { url: canvas.toDataURL('image/png'), maxShift: optics.maxShift };
};

const mapFor = (geometry: GlassGeometry): { url: string; maxShift: number } => {
    const key = [
        Math.round(geometry.width),
        Math.round(geometry.height),
        ...geometry.radii.map((r) => r.toFixed(1)),
        geometry.bezel.toFixed(2),
        geometry.thickness.toFixed(2),
    ].join('|');
    const cached = mapCache.get(key);
    if (cached !== undefined) return cached;
    const built = buildMap(geometry);
    if (mapCache.size >= 48) {
        const oldest = mapCache.keys().next().value;
        if (oldest !== undefined) mapCache.delete(oldest);
    }
    mapCache.set(key, built);
    return built;
};

export const installLiquidGlassRuntime = (): (() => void) => {
    if (typeof document === 'undefined' || typeof ResizeObserver === 'undefined' || typeof MutationObserver === 'undefined') {
        return () => {};
    }

    const container = document.createElementNS(SVG_NS, 'svg');
    container.setAttribute('aria-hidden', 'true');
    container.setAttribute('focusable', 'false');
    container.setAttribute('width', '0');
    container.setAttribute('height', '0');
    container.style.position = 'absolute';
    container.style.width = '0';
    container.style.height = '0';
    container.style.overflow = 'hidden';
    container.style.pointerEvents = 'none';
    const defs = document.createElementNS(SVG_NS, 'defs');
    container.append(defs);
    document.body.append(container);

    const managed = new Map<HTMLElement, Managed>();
    const dirty = new Set<Managed>();
    const transparencyQuery =
        typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-transparency: reduce)') : null;
    let reducedTransparency = transparencyQuery?.matches ?? false;
    let currentSelector = '';
    let refreshFrame = 0;
    let geometryFrame = 0;
    let disposed = false;

    const clearInline = (el: HTMLElement) => {
        el.style.removeProperty('backdrop-filter');
        el.style.removeProperty('-webkit-backdrop-filter');
    };

    const createManaged = (el: HTMLElement, template: string): Managed => {
        filterCounter += 1;
        const filterId = `lg-dyn-${filterCounter}`;
        const filter = document.createElementNS(SVG_NS, 'filter');
        filter.setAttribute('id', filterId);
        filter.setAttribute('filterUnits', 'userSpaceOnUse');
        filter.setAttribute('primitiveUnits', 'userSpaceOnUse');
        filter.setAttribute('color-interpolation-filters', 'sRGB');
        const image = document.createElementNS(SVG_NS, 'feImage');
        image.setAttribute('x', '0');
        image.setAttribute('y', '0');
        image.setAttribute('preserveAspectRatio', 'none');
        image.setAttribute('result', 'map');
        const displacement = document.createElementNS(SVG_NS, 'feDisplacementMap');
        displacement.setAttribute('in', 'SourceGraphic');
        displacement.setAttribute('in2', 'map');
        displacement.setAttribute('xChannelSelector', 'R');
        displacement.setAttribute('yChannelSelector', 'G');
        filter.append(image, displacement);
        defs.append(filter);
        return { el, filter, image, displacement, filterId, template, lastKey: '', lastFilter: '' };
    };

    const teardown = (item: Managed) => {
        resizeObserver.unobserve(item.el);
        clearInline(item.el);
        item.filter.remove();
        dirty.delete(item);
    };

    const applyGeometry = (item: Managed) => {
        if (!item.el.isConnected) return;
        const width = item.el.offsetWidth;
        const height = item.el.offsetHeight;
        if (width < 4 || height < 4) {
            clearInline(item.el);
            item.lastKey = '';
            item.lastFilter = '';
            return;
        }
        const style = getComputedStyle(item.el);
        const radii: [number, number, number, number] = [
            resolveRadius(style.borderTopLeftRadius, width, height),
            resolveRadius(style.borderTopRightRadius, width, height),
            resolveRadius(style.borderBottomRightRadius, width, height),
            resolveRadius(style.borderBottomLeftRadius, width, height),
        ];
        let bezel = num(style.getPropertyValue('--liquid-glass-bezel'));
        if (bezel === null || bezel <= 0) {
            const maxRadius = Math.max(...radii);
            bezel = maxRadius > 0 ? maxRadius : Math.min(18, Math.min(width, height) / 2);
        }
        bezel = Math.min(bezel, Math.min(width, height) / 2);
        const rawThickness = num(style.getPropertyValue('--liquid-glass-thickness'));
        const thickness = Math.max(
            0,
            Math.min(
                rawThickness !== null && rawThickness > 0
                    ? rawThickness
                    : Math.max(1, bezel * DEFAULT_THICKNESS_RATIO),
                Math.min(width, height) / 2,
            ),
        );
        const rawStrength = num(style.getPropertyValue('--liquid-glass-strength'));
        const strength = rawStrength !== null && rawStrength > 0 ? Math.min(2, rawStrength) : 1;
        const key = `${width}x${height}|${radii.map((r) => r.toFixed(1)).join(',')}|${bezel.toFixed(2)}|${thickness.toFixed(2)}|${strength}`;
        if (key === item.lastKey && item.lastFilter) return;

        const map = mapFor({ width, height, radii, bezel, thickness, strength });
        if (!map.url) return;
        item.filter.setAttribute('x', '0');
        item.filter.setAttribute('y', '0');
        item.filter.setAttribute('width', String(width));
        item.filter.setAttribute('height', String(height));
        item.image.setAttribute('href', map.url);
        item.image.setAttribute('x', '0');
        item.image.setAttribute('y', '0');
        item.image.setAttribute('width', String(width));
        item.image.setAttribute('height', String(height));
        item.displacement.setAttribute('scale', String(2 * map.maxShift * strength));

        const resolved = item.template.replace(STATIC_FILTER_REF, `url("#${item.filterId}")`);
        if (resolved !== item.lastFilter) {
            item.el.style.setProperty('-webkit-backdrop-filter', resolved, 'important');
            item.el.style.setProperty('backdrop-filter', resolved, 'important');
            item.lastFilter = resolved;
        }
        item.lastKey = key;
    };

    const flushGeometry = () => {
        geometryFrame = 0;
        if (disposed) return;
        for (const item of Array.from(dirty)) {
            dirty.delete(item);
            if (!managed.has(item.el)) continue;
            applyGeometry(item);
        }
    };

    const scheduleGeometry = (item: Managed) => {
        dirty.add(item);
        if (!geometryFrame) geometryFrame = requestAnimationFrame(flushGeometry);
    };

    const resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
            const item = managed.get(entry.target as HTMLElement);
            if (item) scheduleGeometry(item);
        }
    });

    const refresh = () => {
        refreshFrame = 0;
        if (disposed) return;
        const raw = getComputedStyle(document.documentElement).getPropertyValue('--liquid-glass-targets').trim();
        currentSelector = raw;
        if (reducedTransparency) {
            for (const item of managed.values()) teardown(item);
            managed.clear();
            return;
        }
        let elements: HTMLElement[] = [];
        if (raw) {
            try {
                elements = Array.from(document.querySelectorAll<HTMLElement>(raw)).filter(
                    (el): el is HTMLElement => el instanceof HTMLElement
                );
            } catch {
                elements = [];
            }
        }
        const next = new Set(elements);
        for (const [el, item] of managed) {
            if (!next.has(el) || !el.isConnected) {
                teardown(item);
                managed.delete(el);
            }
        }
        for (const el of elements) {
            if (managed.has(el)) continue;
            const style = getComputedStyle(el);
            const template =
                style.backdropFilter && style.backdropFilter !== 'none' ? style.backdropFilter : '';
            if (!template || !STATIC_FILTER_REF.test(template)) continue;
            const item = createManaged(el, template);
            managed.set(el, item);
            resizeObserver.observe(el);
            applyGeometry(item);
        }
    };

    const scheduleRefresh = () => {
        if (!refreshFrame) refreshFrame = requestAnimationFrame(refresh);
    };

    const observer = new MutationObserver((records) => {
        if (!currentSelector) return;
        let changed = false;
        for (const record of records) {
            if (record.type === 'attributes') {
                const target = record.target;
                if (target instanceof Element && target.matches(currentSelector)) {
                    changed = true;
                    break;
                }
                continue;
            }
            for (const node of Array.from(record.addedNodes)) {
                if (!(node instanceof Element)) continue;
                try {
                    if (node.matches(currentSelector) || node.querySelector(currentSelector)) {
                        changed = true;
                        break;
                    }
                } catch {
                    // A selector without targets in this node; ignore.
                }
            }
            if (changed) break;
            for (const node of Array.from(record.removedNodes)) {
                if (!(node instanceof Element)) continue;
                for (const el of managed.keys()) {
                    if (node === el || node.contains(el)) {
                        changed = true;
                        break;
                    }
                }
                if (changed) break;
            }
            if (changed) break;
        }
        if (changed) scheduleRefresh();
    });

    const onTransparencyChange = () => {
        reducedTransparency = transparencyQuery?.matches ?? false;
        scheduleRefresh();
    };
    transparencyQuery?.addEventListener('change', onTransparencyChange);

    observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-scrolled', 'aria-hidden'],
    });
    refresh();

    return () => {
        disposed = true;
        if (refreshFrame) cancelAnimationFrame(refreshFrame);
        if (geometryFrame) cancelAnimationFrame(geometryFrame);
        transparencyQuery?.removeEventListener('change', onTransparencyChange);
        observer.disconnect();
        resizeObserver.disconnect();
        for (const item of managed.values()) {
            clearInline(item.el);
            item.filter.remove();
        }
        managed.clear();
        dirty.clear();
        container.remove();
        mapCache.clear();
    };
};
