import { t } from '../lib/i18n.ts';
import { formatDate } from './format.ts';
import { formatPrice, priceText } from './model/product.ts';
import type {
    Price,
    ShoppingLine,
    ShoppingList,
} from './model/shoppingList.ts';
import { shopOf } from './model/shoppingList.ts';

/** A price to read, such as `€1,299.90`. */
export function formatAmount({ price, currency }: Price): string {
    return formatPrice(price, currency);
}

/** Where the price of a product comes from and from which day it is. */
export function priceOrigin({ product, each }: ShoppingLine): string {
    const { readAt, sources } = product;
    const date = readAt === null ? undefined : formatDate(readAt);

    if (each && (sources.price === 'typed' || date === undefined)) {
        return date === undefined
            ? t('shopping.typed')
            : t('shopping.typed_read_on', { date });
    }

    return date === undefined
        ? t('shopping.never_read')
        : t(each ? 'shopping.price_read_on' : 'shopping.page_read_on', {
              date,
          });
}

/** The items without a price, as `2 items without a price`. */
export function unpricedText(count: number): string {
    return counted('unpriced', count);
}

/** What the list leaves out, in sentences. */
export function leftOutTexts({
    withoutProduct,
    deleted,
}: ShoppingList): string[] {
    return [
        ...(withoutProduct > 0
            ? [counted('without_product', withoutProduct)]
            : []),
        ...(deleted > 0 ? [counted('deleted', deleted)] : []),
    ];
}

/** The total in one line, such as `€1,240.00 + $80.00 · 2 items without a price`. */
export function totalText(list: ShoppingList): string {
    return [
        ...(list.totals.length > 0
            ? [list.totals.map(formatAmount).join(' + ')]
            : []),
        ...(list.unpriced > 0 ? [unpricedText(list.unpriced)] : []),
    ].join(' · ');
}

/** The list to paste into a message or a note. */
export function listAsText(list: ShoppingList, variantName: string): string {
    const linesOf = (isOwned: boolean) =>
        list.lines.filter((line) => line.isOwned === isOwned).map(lineAsText);
    const owned = linesOf(true);

    return [
        [
            t('shopping.heading', { name: oneLine(variantName) }),
            t('shopping.prices_hint'),
        ],
        ...linesOf(false),
        ...(owned.length > 0 ? [[t('shopping.owned_heading')], ...owned] : []),
        [
            ...totalsAsText(list),
            ...(list.unpriced > 0 ? [unpricedText(list.unpriced)] : []),
            ...leftOutTexts(list),
        ],
    ]
        .filter((block) => block.length > 0)
        .map((block) => block.join('\n'))
        .join('\n\n')
        .concat('\n');
}

function totalsAsText({ lines, totals, unpriced }: ShoppingList): string[] {
    return totals.length === 0 && lines.length > 0 && unpriced === 0
        ? [t('shopping.nothing_to_buy')]
        : totals.map(
              (total) => `${t('shopping.total')} ${formatAmount(total)}`,
          );
}

function lineAsText(line: ShoppingLine): string[] {
    const { product, itemIds, each, total } = line;
    const link = shopOf(product)?.url;

    return [
        `${itemIds.length} × ${oneLine(product.name)}`,
        each && total
            ? t('shopping.each_and_total', {
                  each: formatAmount(each),
                  total: formatAmount(total),
              })
            : t('shopping.price_unknown'),
        priceOrigin(line),
        ...(link ? [link] : []),
    ];
}

/** The same as a file for a spreadsheet. Amounts have a point and no currency. */
export function listAsCsv(list: ShoppingList): string {
    const amount = (price: Price | undefined) =>
        price ? priceText(price.price, price.currency) : '';
    const count = (label: string, number: number) =>
        number > 0 ? [[label, '', String(number)]] : [];

    const rows = [
        [
            t('product.name'),
            t('shopping.shop'),
            t('shopping.quantity'),
            t('shopping.price_each'),
            t('shopping.line_total'),
            t('product.currency'),
            t('shopping.status'),
            t('shopping.price_origin'),
            t('shopping.link'),
        ],
        ...list.lines.map((line) => {
            const shop = shopOf(line.product);

            return [
                line.product.name,
                shop?.name ?? '',
                String(line.itemIds.length),
                line.each ? amount(line.each) : t('shopping.price_unknown'),
                amount(line.total),
                line.each?.currency ?? '',
                t(line.isOwned ? 'shopping.owned' : 'shopping.to_buy'),
                priceOrigin(line),
                shop?.url ?? '',
            ];
        }),
        ...list.totals.map((total) => [
            t('shopping.total'),
            '',
            '',
            '',
            amount(total),
            total.currency,
        ]),
        ...count(t('shopping.csv_unpriced'), list.unpriced),
        ...count(t('shopping.csv_without_product'), list.withoutProduct),
        ...count(t('shopping.csv_deleted'), list.deleted),
        [t('shopping.prices_hint')],
    ];
    const width = rows[0].length;

    // The mark at the start tells Excel that this is UTF-8.
    return `\uFEFF${rows
        .map((row) =>
            Array.from({ length: width }, (_, i) => csvCell(row[i] ?? '')).join(
                ',',
            ),
        )
        .join('\r\n')}\r\n`;
}

/**
 * One cell. A spreadsheet runs a text that starts like a formula, and names come
 * from the pages of shops, so such a text gets an apostrophe. All cells are
 * quoted, so that a semicolon in one starts no new cell either.
 */
export function csvCell(text: string): string {
    const isFormula = /^\s*[=+\-@＝＋－＠]|^[\t\r\n]/.test(text);

    return `"${(isFormula ? `'${text}` : text).replaceAll('"', '""')}"`;
}

/** A name for the file that every system accepts. */
export function csvFileName(variantName: string): string {
    const name = variantName
        // eslint-disable-next-line no-control-regex
        .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    return `${t('shopping.title')}${name ? ` - ${name}` : ''}.csv`;
}

function counted(
    what: 'unpriced' | 'without_product' | 'deleted',
    count: number,
): string {
    return count === 1
        ? t(`shopping.${what}_one`)
        : t(`shopping.${what}_many`, { count });
}

function oneLine(text: string): string {
    return text.replace(/\s+/g, ' ').trim();
}
