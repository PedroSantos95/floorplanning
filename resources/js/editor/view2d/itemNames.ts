import { frontOf, isFlat, itemsBounds } from '../model/footprint.ts';
import type { Bounds, Point } from '../model/geometry.ts';
import { add, scale } from '../model/geometry.ts';
import type { Item } from '../model/items.ts';
import type { OutlinedModels } from '../model/outline.ts';
import { isOnItem } from '../model/outline.ts';
import type { View } from '../model/viewport.ts';
import { toPlan, toScreen } from '../model/viewport.ts';
import { shorten } from './shorten.ts';

const LETTER_WIDTH = 6.5;
const LINE_HEIGHT = 14;
const MARGIN = 8;
/** A shorter piece of a name says nothing. */
const FEWEST_LETTERS = 6;

export type ItemName = {
    text: string;
    /** The middle of the name, in pixels. */
    at: Point;
    /** Degrees. The name runs along the longer side and is never upside down. */
    angle: number;
    width: number;
};

/** How deep the mark at the front of an item is, in pixels. */
export function frontMarkSize({ width, depth }: Item, view: View): number {
    return Math.min(7, (Math.min(width, depth) * view.scale) / 4);
}

/** The name as it fits inside the item at this zoom, clear of its front mark. */
export function nameInItem(
    item: Item,
    name: string,
    view: View,
): ItemName | undefined {
    const [width, depth] = [item.width * view.scale, item.depth * view.scale];
    const isWide = width >= depth;
    const mark = frontMarkSize(item, view);
    const [along, across] = isWide
        ? [width, depth - mark]
        : [depth - mark, width];
    const letters = Math.floor((along - MARGIN) / LETTER_WIDTH);

    if (
        across < LINE_HEIGHT ||
        letters < Math.min(FEWEST_LETTERS, name.length)
    ) {
        return undefined;
    }

    const text = shorten(name, letters);
    const angle = item.rotation + (isWide ? 0 : 90);

    return {
        text,
        at: add(toScreen(view, item), scale(frontOf(item), -mark / 2)),
        // From -90 up to 90.
        angle: ((angle + 90) % 180) - 90,
        width: text.length * LETTER_WIDTH,
    };
}

/** The same, or nothing when an item on top covers the middle of the name. */
export function visibleName(
    item: Item,
    above: readonly Item[],
    name: string,
    view: View,
    models: OutlinedModels,
): ItemName | undefined {
    const found = nameInItem(item, name, view);

    const at = found && toPlan(view, found.at);

    return at && !above.some((other) => isOnItem(other, at, models))
        ? found
        : undefined;
}

/**
 * Where other labels should not be, in pixels: on the items, and on the name of
 * a rug. The rest of a rug is a fine place, because it can fill a room.
 */
export function takenByItems(
    items: readonly Item[],
    nameOf: (item: Item) => string,
    view: View,
): Bounds[] {
    return items.flatMap((item) => {
        if (isFlat(item)) {
            const name = nameInItem(item, nameOf(item), view);

            return name ? [nameBounds(name)] : [];
        }

        const { minX, minY, maxX, maxY } = itemsBounds([item])!;
        const from = toScreen(view, { x: minX, y: minY });
        const to = toScreen(view, { x: maxX, y: maxY });

        return [{ minX: from.x, minY: from.y, maxX: to.x, maxY: to.y }];
    });
}

function nameBounds({ at, angle, width }: ItemName): Bounds {
    const turn = (angle * Math.PI) / 180;
    const [sine, cosine] = [Math.abs(Math.sin(turn)), Math.cos(turn)];
    const x = (width * cosine + LINE_HEIGHT * sine) / 2;
    const y = (width * sine + LINE_HEIGHT * cosine) / 2;

    return {
        minX: at.x - x,
        minY: at.y - y,
        maxX: at.x + x,
        maxY: at.y + y,
    };
}
