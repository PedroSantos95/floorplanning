import type { Item } from './items.ts';
import type { LibraryOutline } from './library.ts';

/*
 * The model of a product that is built from simple shapes. The server has checked
 * the shapes in `app/Products/Parts/CheckedParts.php` and gives them their outline.
 */

/** One shape, in millimetres and degrees in the box of its product. */
export type Part = {
    shape:
        | 'box'
        | 'rounded_box'
        | 'cylinder'
        | 'cone'
        | 'sphere'
        | 'lathe'
        | 'tube'
        | 'extrude';
    size: readonly [number, number, number];
    /** `x` to the right, `y` up from the floor and `z` from the back to the front. */
    position: readonly [number, number, number];
    /** Around x, y and z, as an Euler angle in XYZ order. */
    rotation: readonly [number, number, number];
    color: string;
    radius: number;
    points: readonly (readonly number[])[];
};

/** As `PartsList::forDrawing()` sends it. It fits every size of an item. */
export type CustomModel = {
    parts: readonly Part[];
    /** The same as for a model of the library. */
    outline: LibraryOutline;
    /**
     * Its parts from above, the lowest first, with corners from 0 to 1 over the
     * width and the depth.
     */
    top: readonly {
        color: string;
        points: readonly (readonly [number, number])[];
    }[];
};

/** The custom model that an item shows, or nothing when it shows another one. */
export type CustomOf = (item: Item) => CustomModel | undefined;

/** What an item is drawn from: the library, the plain box or its custom model. */
export type ModelSource = 'library' | 'box' | 'custom';

/**
 * Models by id, for everything that asks for the shape of an item. An item that
 * shows a custom model has the outline of that one, so make the map with this
 * wherever items are drawn or checked.
 */
export function withCustomModels<T extends { id: string }>(
    models: readonly T[],
    customOf: CustomOf,
): ReadonlyMap<string, T> & { customOf: CustomOf } {
    return Object.assign(new Map(models.map((model) => [model.id, model])), {
        customOf,
    });
}
