import type { ItemSize } from './itemSize.ts';
import { outsideLimits } from './itemSize.ts';
import type { LibraryCategory, LibraryModel } from './library.ts';
import { BOX_ID, LIBRARY_CATEGORIES } from './library.ts';
import type { Product } from './product.ts';
import keywords from './productCategories.json' with { type: 'json' };

/*
 * Which model of the library stands for a product. It uses no AI. The words are
 * in `productCategories.json`. A word can be in several categories, and then the
 * size decides. The words under `other` have no model, such as a lamp shade.
 */

/** What a product is matched by. */
export type MatchedProduct = ItemSize &
    Pick<Product, 'name' | 'category' | 'aiCategory'>;

/** Where the category comes from. */
export type CategorySource = 'ai' | 'name' | 'shop';

export type FoundCategories = {
    /** Several when the words fit more than one. Empty when nothing was found. */
    categories: LibraryCategory[];
    source?: CategorySource;
    /** The words that decided. */
    words: string[];
};

export type Candidate = {
    model: LibraryModel;
    /** How far its proportions are from the product's. 0 is the same shape. */
    difference: number;
    /** Its limits allow the size of the product. */
    fits: boolean;
};

export type ProductMatch = {
    /** Nothing only when the library has no box. */
    model: LibraryModel | undefined;
    reason: FoundCategories & {
        result: 'nearest' | 'no_category' | 'no_size';
        /** The models that were compared, the nearest first. */
        candidates: Candidate[];
    };
};

/** The model with the nearest proportions that can have the exact size. */
export function matchProduct(
    product: MatchedProduct,
    library: readonly LibraryModel[],
): ProductMatch {
    const found = categoriesOf(product);
    const candidates = library
        .filter(
            ({ id, category }) =>
                id !== BOX_ID &&
                category !== 'other' &&
                found.categories.includes(category),
        )
        .map((model) => ({
            model,
            difference: differenceInShape(product, model),
            fits: outsideLimits(product, model.limits).length === 0,
        }))
        .sort((a, b) => a.difference - b.difference);
    const nearest = candidates.find(({ fits }) => fits);

    return {
        model: nearest?.model ?? library.find(({ id }) => id === BOX_ID),
        reason: {
            ...found,
            result: nearest
                ? 'nearest'
                : candidates.length > 0
                  ? 'no_size'
                  : 'no_category',
            candidates,
        },
    };
}

/** What kind of furniture a product is, in the categories of the library. */
export function categoriesOf({
    name,
    category,
    aiCategory,
}: Pick<MatchedProduct, 'name' | 'category' | 'aiCategory'>): FoundCategories {
    if (aiCategory) {
        return { categories: [aiCategory], source: 'ai', words: [] };
    }

    // What comes after these words is a part of it or where it goes.
    const [main] = name.split(/\s(?:with|for|without|incl\.?|including)\s/i);
    const last = wordsIn(main).at(-1);
    const byName = last ? categoriesWith([last]) : [];

    // The end of a path such as "Furniture > Sofas" says the most.
    const words =
        (category ?? '')
            .split(/[>|/›»]/)
            .map(wordsIn)
            .findLast((found) => found.length > 0) ?? [];
    const byShop = categoriesWith(words);

    if (last && byName.length > 0) {
        // The shop can say which kind of table a "table" is.
        const both = byName.filter((one) => byShop.includes(one));

        return both.length > 0 && both.length < byName.length
            ? { categories: both, source: 'name', words: [last, ...words] }
            : { categories: byName, source: 'name', words: [last] };
    }

    return byShop.length > 0
        ? { categories: byShop, source: 'shop', words }
        : { categories: [], words: [] };
}

/**
 * How different two shapes are, whatever their size: the ratios of width, depth
 * and height to each other. Twice as wide counts as much as half as wide.
 */
export function differenceInShape(a: ItemSize, b: ItemSize): number {
    const [width, depth, height] = (['width', 'depth', 'height'] as const).map(
        (axis) => Math.log(a[axis] / b[axis]),
    );

    return Math.hypot(width - depth, width - height, depth - height);
}

const KEYWORDS = [...new Set(Object.values(keywords).flat())].map(
    (keyword) => ({ keyword, parts: partsOf(keyword) }),
);

function categoriesWith(found: string[]): LibraryCategory[] {
    const categories = LIBRARY_CATEGORIES.filter((category) =>
        (keywords[category] as string[]).some((one) => found.includes(one)),
    );

    // "Beds & mattresses" are beds.
    return categories.length > 1
        ? categories.filter((category) => category !== 'other')
        : categories;
}

/**
 * The keywords in a text by where they end. A shorter one inside a longer one
 * does not count: a "desk lamp" is no desk, and a "sofa bed" no bed.
 */
function wordsIn(text: string): string[] {
    const parts = partsOf(text);
    const found = KEYWORDS.flatMap(({ keyword, parts: wanted }) =>
        parts.flatMap((_, from) =>
            wanted.every((word, i) => isWord(parts[from + i], word))
                ? [{ keyword, from, to: from + wanted.length }]
                : [],
        ),
    );

    return found
        .filter(
            (one) =>
                !found.some(
                    (other) =>
                        other.from <= one.from &&
                        other.to >= one.to &&
                        other.to - other.from > one.to - one.from,
                ),
        )
        .sort((a, b) => a.to - b.to)
        .map(({ keyword }) => keyword);
}

/** The words in lower case and without accents. */
function partsOf(text: string): string[] {
    return (
        text
            .normalize('NFD')
            .replace(/\p{Diacritic}/gu, '')
            .toLowerCase()
            .match(/[\p{L}\d]+/gu) ?? []
    );
}

/** The same word, also as a plural. */
function isWord(part: string | undefined, word: string): boolean {
    return part === word || part === `${word}s` || part === `${word}es`;
}
