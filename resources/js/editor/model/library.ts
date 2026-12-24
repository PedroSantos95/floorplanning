/** The categories in the order of the panel. */
export const LIBRARY_CATEGORIES = [
    'sofa',
    'armchair',
    'chair',
    'bed',
    'dining-table',
    'coffee-table',
    'desk',
    'wardrobe',
    'shelf',
    'tv-unit',
    'floor-lamp',
    'table-lamp',
    'ceiling-lamp',
    'fridge',
    'oven',
    'washing-machine',
    'plant',
    'rug',
    'other',
] as const;

/** The model that takes any size. It can show the photo of a product. */
export const BOX_ID = 'box';

export type LibraryCategory = (typeof LIBRARY_CATEGORIES)[number];

/**
 * Whether a model lies under other things, such as a rug, stands beside them, or
 * hangs above them, such as a lamp on the ceiling. Only what stands beside other
 * things has to stay clear of them, and only that is in the way of someone who
 * walks.
 */
export const LIBRARY_LAYERS = ['under', 'beside', 'above'] as const;

export type LibraryLayer = (typeof LIBRARY_LAYERS)[number];

/**
 * The shape seen from above, within the width and the depth: all of it, the oval
 * that touches its sides, or the corners of any other shape. Those run clockwise
 * from the back left, from 0 to 1 to the right and from 0 to 1 to the front.
 */
export type LibraryOutline =
    | 'rectangle'
    | 'oval'
    | readonly (readonly [number, number])[];

export type Range = { min: number; max: number };

/** How a lamp gives light. */
export type LampLight = {
    /** To all sides, or down only from under a closed shade. */
    kind: 'point' | 'spot';
    /**
     * The middle of the bulb in millimetres, at the default size: to the right
     * of the middle, up from the lowest point and to the front of the middle.
     */
    at: readonly [right: number, up: number, front: number];
    /** Compared with the other lamps. 1 is an ordinary floor lamp. */
    strength: number;
};

/**
 * A 3D model the app ships with, as the server sends it. In its file the
 * front faces `+z`, which is down on the plan, and the lowest point is at 0.
 */
export type LibraryModel = {
    /** The same on every computer and after every update. */
    id: string;
    name: string;
    category: LibraryCategory;
    /** The default size, which is the size of the shape in the file. */
    width: number;
    depth: number;
    height: number;
    /** The smallest and the largest size on each axis. */
    limits: { width: Range; depth: Range; height: Range };
    mount: 'floor' | 'ceiling';
    layer: LibraryLayer;
    outline: LibraryOutline;
    emitsLight: boolean;
    /** Only a model that gives light has it. */
    light: LampLight | null;
    tintable: boolean;
    keepsProportions: boolean;
    modelUrl: string;
    pictureUrl: string;
};

/** What the 3D view needs to draw items of a model. */
export type DrawnModel = Pick<
    LibraryModel,
    'id' | 'width' | 'depth' | 'height' | 'modelUrl' | 'tintable' | 'light'
>;

/** Lower case and without accents. */
function plain(text: string): string {
    return text
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase();
}

/** What has every word of the query in its name or category, also products. */
export function searchLibrary<
    Model extends { name: string; category: string | null },
>(
    models: readonly Model[],
    query: string,
    labelOf: (category: Model['category']) => string,
): Model[] {
    const words = plain(query).split(/\s+/).filter(Boolean);

    return models.filter(({ name, category }) => {
        const text = plain(`${name} ${labelOf(category)}`);

        return words.every((word) => text.includes(word));
    });
}

/** The models by category, without the empty categories. */
export function groupByCategory<Model extends Pick<LibraryModel, 'category'>>(
    models: Model[],
): { category: LibraryCategory; models: Model[] }[] {
    return LIBRARY_CATEGORIES.map((category) => ({
        category,
        models: models.filter((model) => model.category === category),
    })).filter((group) => group.models.length > 0);
}
