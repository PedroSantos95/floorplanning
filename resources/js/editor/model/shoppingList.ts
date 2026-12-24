import type { Item } from './items.ts';
import type { Product, ProductReading } from './product.ts';
import type { ProductsById } from './productItem.ts';
import { productOf } from './productItem.ts';

/*
 * What a variant costs and where to buy it. It is worked out from the items and
 * the products and never stored. Only `owned` is, the products that the user has
 * already.
 */

/** A price in whole minor units, such as cents. */
export type Price = { price: number; currency: string };

export type ShoppingLine = {
    product: Product;
    /** The items that stand for it. */
    itemIds: string[];
    /** Nothing when the price is unknown. */
    each: Price | undefined;
    total: Price | undefined;
    /** The user has it already, so it is in no total and in no count. */
    isOwned: boolean;
};

export type ShoppingList = {
    /** Every product once, in the order in which the first items came. */
    lines: ShoppingLine[];
    /** One for each currency. They are never added together. */
    totals: Price[];
    /** How many items to buy have no price. */
    unpriced: number;
    /** How many items have no product, such as those of the library. */
    withoutProduct: number;
    /** How many items have a product that was deleted. */
    deleted: number;
};

/** The one place where a list and its total are worked out. */
export function shoppingList(
    { items, owned }: { items: readonly Item[]; owned: readonly number[] },
    products: ProductsById,
): ShoppingList {
    const ownedIds = new Set(owned);
    const lines = new Map<number, ShoppingLine>();
    const totals = new Map<string, number>();
    const list = { unpriced: 0, withoutProduct: 0, deleted: 0 };

    for (const item of items) {
        const product = productOf(item, products);

        if (!product) {
            list[item.productId === undefined ? 'withoutProduct' : 'deleted']++;

            continue;
        }

        const line = lines.get(product.id) ?? {
            product,
            itemIds: [],
            each: priceOf(product),
            total: undefined,
            isOwned: ownedIds.has(product.id),
        };

        line.itemIds.push(item.id);
        lines.set(product.id, line);
    }

    for (const line of lines.values()) {
        const quantity = line.itemIds.length;

        if (line.each) {
            const { price, currency } = line.each;

            line.total = { price: price * quantity, currency };
        }

        if (line.isOwned) {
            continue;
        }

        if (line.total) {
            const { price, currency } = line.total;

            totals.set(currency, (totals.get(currency) ?? 0) + price);
        } else {
            list.unpriced += quantity;
        }
    }

    return {
        ...list,
        lines: [...lines.values()],
        totals: [...totals].map(([currency, price]) => ({ price, currency })),
    };
}

/** Say whether the user has a product already. */
export function setOwned(
    owned: number[],
    productId: number,
    isOwned: boolean,
): number[] {
    if (owned.includes(productId) === isOwned) {
        return owned;
    }

    return isOwned
        ? [...owned, productId]
        : owned.filter((id) => id !== productId);
}

/** The address of the page and the name of the shop, for a web address only. */
export function shopOf({
    url,
}: Pick<Product, 'url'>): { url: string; name: string } | undefined {
    const address =
        url !== null && URL.canParse(url) ? new URL(url) : undefined;

    return address && ['http:', 'https:'].includes(address.protocol)
        ? { url: address.href, name: address.hostname.replace(/^www\./, '') }
        : undefined;
}

/** What to do with the price of a page that was read again. */
export type NewPrice =
    /** The page has none, so the stored one and its date stay. */
    | { action: 'keep' }
    | { action: 'store'; price: Price }
    /** The user typed another one, which only they may give up. */
    | { action: 'ask'; price: Price };

export function newPriceOf(
    product: Pick<Product, 'price' | 'currency' | 'sources'>,
    reading: Pick<ProductReading, 'price' | 'currency'>,
): NewPrice {
    const price = priceOf(reading);

    if (!price) {
        return { action: 'keep' };
    }

    const stored = priceOf(product);

    return {
        action:
            stored &&
            product.sources.price === 'typed' &&
            !isSamePrice(stored, price)
                ? 'ask'
                : 'store',
        price,
    };
}

export function priceOf({
    price,
    currency,
}: Pick<Product, 'price' | 'currency'>): Price | undefined {
    return price === null || currency === null
        ? undefined
        : { price, currency };
}

export function isSamePrice(a: Price | undefined, b: Price | undefined) {
    return a?.price === b?.price && a?.currency === b?.currency;
}
