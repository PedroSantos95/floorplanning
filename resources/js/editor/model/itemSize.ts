import type { Item } from './items.ts';
import type { LibraryModel, Range } from './library.ts';
import { BOX_ID } from './library.ts';
import general from './limits.json' with { type: 'json' };

/*
 * How large an item may be. Everything that changes a size asks these
 * functions, and `app/Homes/ItemSize.php` checks the same limits on the server.
 * Both sides are tested with `tests/fixtures/item-sizes.json`.
 */

export type ItemSize = Pick<Item, 'width' | 'depth' | 'height'>;
export type ItemAxis = keyof ItemSize;
export type SizeLimits = LibraryModel['limits'];

/** What a model says about sizes. */
export type SizedModel = ItemSize & Pick<LibraryModel, 'limits'>;

export const ITEM_AXES = ['width', 'depth', 'height'] as const;

/** The axes on which a size is smaller or larger than allowed. */
export function outsideLimits(size: ItemSize, limits: SizeLimits): ItemAxis[] {
    return ITEM_AXES.filter(
        (axis) =>
            size[axis] < limits[axis].min || size[axis] > limits[axis].max,
    );
}

/** The nearest allowed size, each axis on its own. */
export function heldSize(size: ItemSize, limits: SizeLimits): ItemSize {
    return eachAxis((axis) => within(size[axis], limits[axis]));
}

/** The model of an item. One that is not in the library has general limits. */
export function sizedModelOf(
    item: Item,
    library: ReadonlyMap<string, SizedModel>,
): SizedModel {
    const { itemSize } = general;

    return (
        library.get(item.libraryModelId) ?? {
            ...sizeOf(item),
            limits: { width: itemSize, depth: itemSize, height: itemSize },
        }
    );
}

/**
 * The size after one axis gets another length. In proportion the other two
 * change with it, and all three stop as soon as one of them is at its limit.
 */
export function resized(
    size: ItemSize,
    axis: ItemAxis,
    length: number,
    model: SizedModel,
    keepsProportions: boolean,
): {
    size: ItemSize;
    /** What this axis can be now. In proportion that is less than its limits. */
    range: Range;
    /** The length was outside the range. */
    isHeld: boolean;
} {
    const { limits } = model;
    const now = heldSize(size, limits);

    if (!keepsProportions) {
        const range = limits[axis];
        const held = within(length, range);

        return {
            size: { ...now, [axis]: held },
            range,
            isHeld: held !== Math.round(length),
        };
    }

    const basis = isInProportion(now, model) ? sizeOf(model) : now;
    const factors = {
        min: Math.max(...ITEM_AXES.map((one) => limits[one].min / basis[one])),
        max: Math.min(...ITEM_AXES.map((one) => limits[one].max / basis[one])),
    };
    const range = {
        min: Math.round(basis[axis] * factors.min),
        max: Math.round(basis[axis] * factors.max),
    };
    const held = within(length, range);
    const factor = clamp(held / basis[axis], factors);

    return {
        size:
            held === now[axis]
                ? now
                : eachAxis((one) => within(basis[one] * factor, limits[one])),
        range,
        isHeld: held !== Math.round(length),
    };
}

/**
 * The items with every size within the limits of its model, for a home that was
 * saved when these were wider. An item with a product becomes a box instead,
 * because its size is the size of something real. The same list comes back when
 * all sizes are allowed.
 */
export function heldItems(
    items: Item[],
    library: ReadonlyMap<string, SizedModel>,
): Item[] {
    const held = items.map((item) => {
        const { limits } = sizedModelOf(item, library);

        if (outsideLimits(item, limits).length === 0) {
            return item;
        }

        const box =
            item.productId === undefined ? undefined : library.get(BOX_ID);

        return box && outsideLimits(item, box.limits).length === 0
            ? { ...item, libraryModelId: BOX_ID }
            : { ...item, ...heldSize(item, limits) };
    });

    return held.some((item, index) => item !== items[index]) ? held : items;
}

export function sizeOf({ width, depth, height }: ItemSize): ItemSize {
    return { width, depth, height };
}

export function isSameSize(a: ItemSize, b: ItemSize): boolean {
    return ITEM_AXES.every((axis) => a[axis] === b[axis]);
}

/**
 * Whether a size is the default size times one factor, apart from rounding. The
 * default size is then used to go on, so that rounding never adds up.
 */
function isInProportion(size: ItemSize, model: ItemSize): boolean {
    const factor = (axis: ItemAxis, rounding: number) =>
        (size[axis] + rounding) / model[axis];

    return (
        Math.max(...ITEM_AXES.map((axis) => factor(axis, -0.5))) <=
        Math.min(...ITEM_AXES.map((axis) => factor(axis, 0.5)))
    );
}

function eachAxis(lengthOf: (axis: ItemAxis) => number): ItemSize {
    return {
        width: lengthOf('width'),
        depth: lengthOf('depth'),
        height: lengthOf('height'),
    };
}

/** In whole millimetres. */
function within(length: number, range: Range): number {
    return clamp(Math.round(length), range);
}

function clamp(value: number, { min, max }: Range): number {
    return Math.min(max, Math.max(min, value));
}
