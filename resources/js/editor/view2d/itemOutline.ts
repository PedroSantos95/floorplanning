import { footprintOf } from '../model/footprint.ts';
import type { Item } from '../model/items.ts';
import type { View } from '../model/viewport.ts';
import { toScreen } from '../model/viewport.ts';

/** The footprint as an SVG path, in pixels. */
export function itemOutline(item: Item, view: View): string {
    return `M${footprintOf(item)
        .map((corner) => toScreen(view, corner))
        .map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`)
        .join('L')}Z`;
}
