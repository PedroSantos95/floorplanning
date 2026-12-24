import type { LightColour } from './lamps.ts';
import type { LibraryModel } from './library.ts';
import type { Dismissal } from './warnings.ts';

/**
 * An item placed in a variant. The server checks the list in
 * `app/Homes/ItemsDocument.php`. Change both together.
 */
export type Item = {
    id: string;
    /** The model it is drawn with, see `library.ts`. */
    libraryModelId: string;
    /** Centre of the item on the plan. */
    x: number;
    y: number;
    /**
     * Degrees clockwise on the plan, from 0 up to but not including 360. At 0
     * the front faces down on the plan. What that means for points and for the
     * 3D view is in `footprint.ts`.
     */
    rotation: number;
    width: number;
    depth: number;
    height: number;
    /**
     * Distance from the floor to the bottom of the item. It is 0 and means
     * nothing for an item on the ceiling, which hangs from wherever the ceiling
     * is.
     */
    elevation: number;
    /** Copied from the model. */
    mount: 'floor' | 'ceiling';
    /**
     * The product it stands for, see `productItem.ts`. The id stays when the
     * product is deleted, and then there is no product with it.
     */
    productId?: number;
    /**
     * The item shows the custom model of its product, see `customModel.ts`.
     * Without one, as when the product was deleted, it shows its library model.
     */
    modelSource?: 'custom';
    /** The colour of the product, such as `#3c66a0`. */
    colour?: string;
    /** How a lamp is set. `lightOf` in `lamps.ts` says what missing ones mean. */
    lightOn?: boolean;
    /** In whole percent. */
    lightStrength?: number;
    lightColour?: LightColour;
};

/** Where an item is and which way it faces. */
export type Placement = Pick<Item, 'x' | 'y' | 'rotation'>;

/** One furniture arrangement of a home, as the server sends it. */
export type Variant = {
    id: number;
    name: string;
    items: Item[];
    itemsVersion: number;
    /** The warnings about these items that the user has accepted. */
    dismissals: Dismissal[];
    dismissalsVersion: number;
    /** The products that the user has already and does not have to buy. */
    owned: number[];
    ownedVersion: number;
};

/** An item of a model at its default size. It still needs its place. */
export function newItem(
    { id: libraryModelId, width, depth, height, mount }: LibraryModel,
    id: string,
): Item {
    return {
        id,
        libraryModelId,
        x: 0,
        y: 0,
        rotation: 0,
        width,
        depth,
        height,
        elevation: 0,
        mount,
    };
}
