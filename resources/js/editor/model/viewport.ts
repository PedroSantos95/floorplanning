import type { Bounds, Point } from './geometry.ts';

/**
 * Which part of the plan is on the screen. `x` and `y` are where the plan's
 * origin sits, in pixels. `scale` is pixels per millimetre.
 */
export type View = Point & { scale: number };

export type Size = { width: number; height: number };

/** From about 500 m across the screen to 2 pixels for each millimetre. */
const MIN_SCALE = 0.002;
const MAX_SCALE = 2;

/** One metre is 100 pixels. Fitting a small plan does not go closer. */
export const START_SCALE = 0.1;
const MAX_FIT_SCALE = 0.2;

/** Room around a fitted plan for the lengths beside the walls. */
const FIT_MARGIN = 90;

export function toScreen({ x, y, scale }: View, point: Point): Point {
    return { x: point.x * scale + x, y: point.y * scale + y };
}

export function toPlan({ x, y, scale }: View, point: Point): Point {
    return { x: (point.x - x) / scale, y: (point.y - y) / scale };
}

/** The view that shows a point of the plan at a point of the screen. */
export function placeAt(scale: number, plan: Point, screen: Point): View {
    return {
        x: screen.x - plan.x * scale,
        y: screen.y - plan.y * scale,
        scale,
    };
}

/** Zoom and keep what is under the pointer where it is. */
export function zoomAt(view: View, screen: Point, factor: number): View {
    const scale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);

    return placeAt(scale, toPlan(view, screen), screen);
}

/** The view that shows all of the bounds, or an empty plan. */
export function fitView(bounds: Bounds | undefined, size: Size): View {
    const centre = { x: size.width / 2, y: size.height / 2 };

    if (!bounds) {
        return placeAt(START_SCALE, { x: 0, y: 0 }, centre);
    }

    const { minX, minY, maxX, maxY } = bounds;
    const room = (pixels: number) => Math.max(pixels - 2 * FIT_MARGIN, 50);
    const scale = Math.min(
        room(size.width) / Math.max(maxX - minX, 1),
        room(size.height) / Math.max(maxY - minY, 1),
        MAX_FIT_SCALE,
    );

    return placeAt(
        Math.max(scale, MIN_SCALE / 10),
        { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
        centre,
    );
}

/** Whether all of the bounds are on the screen. An empty plan always is. */
export function isInView(
    bounds: Bounds | undefined,
    view: View,
    { width, height }: Size,
): boolean {
    if (!bounds) {
        return true;
    }

    const from = toScreen(view, { x: bounds.minX, y: bounds.minY });
    const to = toScreen(view, { x: bounds.maxX, y: bounds.maxY });

    return from.x >= 0 && from.y >= 0 && to.x <= width && to.y <= height;
}

/** Millimetres between the thin grid lines. Every tenth line is stronger. */
export function gridStep(scale: number): number {
    return Math.max(10, 10 ** Math.ceil(Math.log10(8 / scale)));
}

/** A round length of 1, 2 or 5 that is at most `pixels` wide. */
export function scaleBarLength(scale: number, pixels: number): number {
    const longest = pixels / scale;
    const unit = 10 ** Math.floor(Math.log10(longest));

    return unit * ([5, 2].find((times) => times * unit <= longest) ?? 1);
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}
