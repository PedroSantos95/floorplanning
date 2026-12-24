import currencies from './currencies.json' with { type: 'json' };
import type { CustomModel } from './customModel.ts';
import { parseCentimetres } from './length.ts';
import type { LibraryCategory } from './library.ts';
import limits from './limits.json' with { type: 'json' };

/** The known currencies with their number of decimals. */
const DECIMALS: Record<string, number> = currencies;

export const CURRENCIES = Object.keys(currencies);

export const PRODUCT_AXES = ['width', 'depth', 'height'] as const;

export type ProductAxis = (typeof PRODUCT_AXES)[number];

/** Where a value came from. `typed` is also a photo that was uploaded. */
export type ProductSource = 'structured' | 'tags' | 'text' | 'ai' | 'typed';

type ProductValues = {
    /** Whole minor units, such as cents. */
    price: number | null;
    currency: string | null;
    colour: string | null;
    /** In the words of the shop. */
    category: string | null;
    sources: Partial<
        Record<
            ProductAxis | 'name' | 'price' | 'colour' | 'category' | 'photo',
            ProductSource
        >
    >;
    photoUrl: string | null;
};

/** A saved product, as `Product::forEditor()` sends it. */
export type Product = ProductValues &
    Record<ProductAxis, number> & {
        id: number;
        name: string;
        /** Empty for a product without a page. */
        url: string | null;
        /** What the AI has called it, when it was asked for the size. */
        aiCategory: LibraryCategory | null;
        /** Empty when the page was never read. */
        readAt: string | null;
        /** Built from its photo, or from an earlier photo. */
        customModel: (CustomModel & { isOfPhoto: boolean }) | null;
    };

/** Sizes on a page that does not say which is which. */
export type SizesToAssign = { axes: ProductAxis[]; sizes: number[] };

/** What a page says about its product, before the user has confirmed it. */
export type ProductReading = ProductValues &
    Record<ProductAxis, number | null> & {
        name: string | null;
        url: string;
        readAt: string;
        assign: SizesToAssign | null;
        notes: ('unit_assumed' | 'several_sizes' | 'photo_failed')[];
    };

/** Every order in which numbers can belong to these axes, the usual first. */
export function ordersOf<Axis>(axes: readonly Axis[]): Axis[][] {
    return axes.length < 2
        ? [[...axes]]
        : axes.flatMap((first) =>
              ordersOf(axes.filter((axis) => axis !== first)).map((rest) => [
                  first,
                  ...rest,
              ]),
          );
}

/** Read a size the user typed, when an item can have it. */
export function parseProductSize(text: string): number | undefined {
    const { min, max } = limits.itemSize;
    const size = parseCentimetres(text);

    return size !== undefined && size >= min && size <= max ? size : undefined;
}

/** A size as the text of its field, in centimetres. */
export function productSizeText(millimetres: number | null): string {
    return millimetres === null ? '' : String(millimetres / 10);
}

/**
 * Read a price the user typed, in whole minor units. The last sign is the
 * decimal sign, unless three digits follow it. It never becomes a floating
 * point number.
 */
export function parsePrice(text: string, currency: string): number | undefined {
    const digits = text.replace(/[\s'’]/g, '');
    const decimals = DECIMALS[currency];

    if (decimals === undefined) {
        return undefined;
    }

    const grouped =
        /^(\d{1,3}(?:,\d{3})+)(?:\.(\d*))?$/.exec(digits) ??
        /^(\d{1,3}(?:\.\d{3})+)(?:,(\d*))?$/.exec(digits);
    // With three decimals, one group of three is the decimals.
    const isGrouped =
        grouped !== null &&
        (decimals !== 3 || grouped[2] !== undefined || grouped[1].length > 7);
    const match = isGrouped ? grouped : /^(\d+)(?:[.,](\d*))?$/.exec(digits);

    if (!match) {
        return undefined;
    }

    const fraction = (match[2] ?? '').replace(/0+$/, '');
    const price = Number(
        match[1].replace(/[.,]/g, '') + fraction.padEnd(decimals, '0'),
    );

    return fraction.length <= decimals && price > 0 && price <= 99_999_999_999
        ? price
        : undefined;
}

/** A price to read, such as `€1,299.90`. */
export function formatPrice(price: number, currency: string): string {
    const decimals = DECIMALS[currency] ?? 2;

    return new Intl.NumberFormat('en', {
        style: 'currency',
        currency,
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    }).format(Number(priceText(price, currency)));
}

/** A price as the text of its field, such as `1299.90`. */
export function priceText(
    price: number | null,
    currency: string | null,
): string {
    if (price === null) {
        return '';
    }

    const decimals = DECIMALS[currency ?? ''] ?? 2;
    const digits = String(price).padStart(decimals + 1, '0');

    return decimals === 0
        ? digits
        : `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`;
}
