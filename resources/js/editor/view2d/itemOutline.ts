import type { Item } from '../model/items.ts';
import type { OutlinedModels } from '../model/outline.ts';
import { outlineOf, ownOutline } from '../model/outline.ts';
import type { View } from '../model/viewport.ts';
import { toScreen } from '../model/viewport.ts';

/** This near to the front, as a part of the depth, a line belongs to it. */
const AT_FRONT = 0.04;

/**
 * An item around its middle and not turned, in pixels: its outline, the line at
 * its front, and the middle of that line.
 */
export function ownPaths(
    item: Item,
    view: View,
    models: OutlinedModels,
): { outline: string; front: string; frontAt: number } {
    const points = ownOutline(item, models);
    const front = points.filter(({ y }) => y >= item.depth * (0.5 - AT_FRONT));
    const line = (some: typeof points) =>
        `M${some
            .map(
                ({ x, y }) =>
                    `${(x * view.scale).toFixed(1)} ${(y * view.scale).toFixed(1)}`,
            )
            .join('L')}`;

    return {
        outline: `${line(points)}Z`,
        front: line(front),
        frontAt: ((front[0].x + front.at(-1)!.x) / 2) * view.scale,
    };
}

/** The outline as an SVG path, in pixels. */
export function itemOutline(
    item: Item,
    view: View,
    models: OutlinedModels,
): string {
    return `M${outlineOf(item, models)
        .map((corner) => toScreen(view, corner))
        .map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`)
        .join('L')}Z`;
}
