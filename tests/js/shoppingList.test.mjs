import assert from 'node:assert/strict';
import test from 'node:test';
import {
    newPriceOf,
    setOwned,
    shoppingList,
    shopOf,
} from '../../resources/js/editor/model/shoppingList.ts';
import {
    csvCell,
    csvFileName,
    leftOutTexts,
    listAsCsv,
    listAsText,
    priceOrigin,
    totalText,
} from '../../resources/js/editor/shoppingListTexts.ts';
import { itemOf } from './plans.mjs';

const productOf = (id, change = {}) => ({
    id,
    name: `Product ${id}`,
    url: `https://www.shop.example/${id}`,
    price: 10000,
    currency: 'EUR',
    sources: { price: 'structured' },
    readAt: '2026-12-23T12:00:00+00:00',
    photoUrl: null,
    ...change,
});

const SOFA = productOf(1, { name: 'Harbour sofa', price: 89999 });
const CHAIR = productOf(2, { name: 'Oak chair', price: 4995 });
const LAMP = productOf(3, { name: 'Lamp', price: 8010, currency: 'USD' });
const RUG = productOf(4, {
    name: 'Rug',
    price: null,
    currency: null,
    sources: {},
});

/** A list of items with these products, in this order. */
const listOf = (ids, owned = [], products = [SOFA, CHAIR, LAMP, RUG]) =>
    shoppingList(
        {
            items: ids.map((productId, index) =>
                itemOf({
                    id: `i${index}`,
                    ...(productId ? { productId } : {}),
                }),
            ),
            owned,
        },
        new Map(products.map((product) => [product.id, product])),
    );

const linesOf = ({ lines }) =>
    lines.map(({ product, itemIds, total }) => [
        product.id,
        itemIds.length,
        total?.price,
    ]);

await test('a product has one line with its quantity until its last item is gone', () => {
    const list = listOf([1, 2, 2, undefined, 2, 2]);

    assert.deepEqual(linesOf(list), [
        [1, 1, 89999],
        [2, 4, 19980],
    ]);
    assert.deepEqual(list.lines[1].itemIds, ['i1', 'i2', 'i4', 'i5']);
    assert.deepEqual(list.totals, [{ price: 109979, currency: 'EUR' }]);
    assert.equal(list.withoutProduct, 1);

    assert.deepEqual(linesOf(listOf([1, 2, 2])), [
        [1, 1, 89999],
        [2, 2, 9990],
    ]);
    assert.deepEqual(linesOf(listOf([1])), [[1, 1, 89999]]);
    assert.deepEqual(listOf([]), {
        lines: [],
        totals: [],
        unpriced: 0,
        withoutProduct: 0,
        deleted: 0,
    });
});

await test('currencies are never added together', () => {
    const list = listOf([1, 3, 3]);

    assert.deepEqual(list.totals, [
        { price: 89999, currency: 'EUR' },
        { price: 16020, currency: 'USD' },
    ]);
    assert.equal(totalText(list), '€899.99 + $160.20');
});

await test('totals are exact where floating point numbers are not', () => {
    // 0.1 + 0.2, and 3 × 1.1, are not what they should be as fractions.
    const list = listOf(
        [1, 2, 3, 3, 3],
        [],
        [
            productOf(1, { price: 10 }),
            productOf(2, { price: 20 }),
            productOf(3, { price: 1100, currency: 'KWD' }),
        ],
    );

    assert.deepEqual(list.totals, [
        { price: 30, currency: 'EUR' },
        { price: 3300, currency: 'KWD' },
    ]);
    assert.equal(
        totalText(
            listOf(
                Array(1000).fill(1),
                [],
                [productOf(1, { price: 99_999_999_999 })],
            ),
        ),
        '€999,999,999,990.00',
    );
});

await test('items without a price are counted apart', () => {
    assert.equal(
        totalText(listOf([1, 4, 4])),
        '€899.99 · 2 items without a price',
    );
    assert.equal(totalText(listOf([4])), '1 item without a price');
    assert.equal(listOf([4]).lines[0].total, undefined);
    assert.equal(totalText(listOf([undefined])), '');
});

await test('what the user owns stays in the list and out of the total', () => {
    const list = listOf([1, 2, 4], [1, 4]);

    assert.equal(list.lines.length, 3);
    assert.deepEqual(
        list.lines.map(({ isOwned }) => isOwned),
        [true, false, true],
    );
    assert.equal(totalText(list), '€49.95');
    assert.equal(list.unpriced, 0);

    const owned = [1];
    assert.deepEqual(setOwned(owned, 2, true), [1, 2]);
    assert.deepEqual(setOwned(owned, 1, false), []);
    assert.equal(setOwned(owned, 1, true), owned);
    assert.equal(setOwned(owned, 2, false), owned);
});

await test('items of a deleted product are counted and do not disappear', () => {
    const list = listOf([1, 99, 99, undefined], [99]);

    assert.equal(list.lines.length, 1);
    assert.equal(list.deleted, 2);
    assert.equal(list.withoutProduct, 1);
    assert.equal(totalText(list), '€899.99');
    assert.match(leftOutTexts(list)[1], /^2 items are of products you have de/);
});

await test('only a web address becomes a link', () => {
    assert.deepEqual(shopOf(SOFA), {
        url: 'https://www.shop.example/1',
        name: 'shop.example',
    });

    for (const url of [
        null,
        '',
        'shop.example',
        'javascript:alert(1)',
        ' JavaScript:alert(1)',
        'data:text/html,x',
        'file:///etc/passwd',
        'ftp://shop.example',
    ]) {
        assert.equal(shopOf({ url }), undefined, String(url));
    }
});

await test('a price that was typed is never replaced without asking', () => {
    const typed = productOf(1, { sources: { price: 'typed' } });
    const page = (price, currency = price && 'EUR') => ({ price, currency });

    assert.equal(newPriceOf(SOFA, page(5)).action, 'store');
    assert.equal(newPriceOf(RUG, page(5)).action, 'store');
    assert.equal(newPriceOf(SOFA, page(null)).action, 'keep');
    assert.equal(newPriceOf(typed, page(null)).action, 'keep');
    assert.equal(newPriceOf(typed, page(5)).action, 'ask');
    assert.equal(newPriceOf(typed, page(10000, 'USD')).action, 'ask');
    // The shop agrees with the user.
    assert.equal(newPriceOf(typed, page(10000)).action, 'store');
});

await test('every line says where its price is from', () => {
    const originOf = (product) =>
        priceOrigin(listOf([1], [], [product]).lines[0]);
    const typed = { sources: { price: 'typed' } };

    assert.equal(originOf(productOf(1)), 'Price read on Dec 23, 2026');
    assert.equal(
        originOf(productOf(1, typed)),
        'Price typed by you. Page read on Dec 23, 2026',
    );
    assert.equal(
        originOf(productOf(1, { ...typed, readAt: null })),
        'Price typed by you',
    );
    assert.equal(
        originOf(productOf(1, { price: null, currency: null })),
        'Page read on Dec 23, 2026',
    );
});

await test('the copied text follows the ticks and says from when the prices are', () => {
    const name = 'Two\nlines';
    const products = [{ ...SOFA, name }, CHAIR, RUG];

    assert.equal(
        listAsText(listOf([1, 2, 2, 4, 99, undefined], [2], products), 'Main'),
        `Shopping list: Main
Prices are what the shop showed on the day they were read.

1 × Two lines
€899.99 each, €899.99 together
Price read on Dec 23, 2026
https://www.shop.example/1

1 × Rug
Price unknown
Page read on Dec 23, 2026
https://www.shop.example/4

Already owned, not in the total

2 × Oak chair
€49.95 each, €99.90 together
Price read on Dec 23, 2026
https://www.shop.example/2

Total €899.99
1 item without a price
1 item has no product, so it is not in this list.
1 item is of a product you have deleted, so its price is not in the total.
`,
    );
    assert.match(
        listAsText(listOf([1], [1]), 'Main'),
        /\n\nNothing left to buy\n$/,
    );
});

/** Read a CSV file the way a spreadsheet does. */
function parseCsv(text) {
    const rows = [[]];
    let rest = text.replace(/^\uFEFF/, '');

    while (rest) {
        const [cell, content, end] = /^"((?:[^"]|"")*)"(,|\r\n)/.exec(rest);

        rows.at(-1).push(content.replaceAll('""', '"'));
        rest = rest.slice(cell.length);

        if (end === '\r\n' && rest) {
            rows.push([]);
        }
    }

    return rows;
}

await test('the file has the same as the list', () => {
    const name = 'Sofa "Harbour", blue\r\nwith; cushions';
    const rows = parseCsv(
        listAsCsv(
            listOf(
                [1, 2, 2, 3, 4, 99, undefined],
                [2],
                [{ ...SOFA, name }, CHAIR, LAMP, RUG],
            ),
        ),
    );

    assert.equal(new Set(rows.map(({ length }) => length)).size, 1);
    assert.equal(rows[0][0], 'Name');
    assert.deepEqual(rows[1], [
        name,
        'shop.example',
        '1',
        '899.99',
        '899.99',
        'EUR',
        'To buy',
        'Price read on Dec 23, 2026',
        'https://www.shop.example/1',
    ]);
    assert.deepEqual(rows[2].slice(2, 7), [
        '2',
        '49.95',
        '99.90',
        'EUR',
        'Already owned',
    ]);
    assert.deepEqual(rows[4].slice(2, 6), ['1', 'Price unknown', '', '']);
    assert.deepEqual(
        rows.slice(5).map((row) => row.filter(Boolean)),
        [
            ['Total', '899.99', 'EUR'],
            ['Total', '80.10', 'USD'],
            ['Items without a price', '1'],
            ['Items without a product', '1'],
            ['Items of deleted products', '1'],
            ['Prices are what the shop showed on the day they were read.'],
        ],
    );
});

await test('a spreadsheet does not run a name as a formula', () => {
    for (const name of [
        '=1+1',
        '+1',
        '-1',
        '@SUM(1)',
        '\t=1+1',
        '\r=1+1',
        '\n=1+1',
        '\tplain',
        '\rplain',
        ' =1+1',
        '＝1+1',
    ]) {
        assert.equal(csvCell(name), `"'${name}"`, JSON.stringify(name));
        const list = listOf([1], [], [{ ...SOFA, name }]);
        assert.equal(parseCsv(listAsCsv(list))[1][0], `'${name}`);
    }

    assert.equal(csvCell('="a"'), `"'=""a"""`);
    assert.equal(csvCell('Sofa = bed'), '"Sofa = bed"');
    assert.equal(csvCell('12.50'), '"12.50"');
});

await test('the file has a name that every system accepts', () => {
    assert.equal(csvFileName('Main'), 'Shopping list - Main.csv');
    assert.equal(
        csvFileName('../a:b\\c\n"d"?'),
        'Shopping list - .. a b c d.csv',
    );
    assert.equal(csvFileName('??'), 'Shopping list.csv');
});
