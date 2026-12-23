/**
 * An item placed in a variant. The server checks the list in
 * `app/Homes/ItemsDocument.php`. Change both together.
 */
export type Item = {
    id: string;
    /** Centre of the item on the plan. */
    x: number;
    y: number;
    /** Degrees, from 0 up to but not including 360. */
    rotation: number;
    width: number;
    depth: number;
    height: number;
    /** Distance from the floor to the bottom of the item. */
    elevation: number;
};

/** One furniture arrangement of a home, as the server sends it. */
export type Variant = {
    id: number;
    name: string;
    items: Item[];
    itemsVersion: number;
};
