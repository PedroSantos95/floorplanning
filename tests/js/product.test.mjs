import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    ordersOf,
    parsePrice,
    parseProductSize,
    priceText,
    productSizeText,
} from '../../resources/js/editor/model/product.ts';

await test('a typed price becomes whole minor units', () => {
    const prices = [
        ['499', 'EUR', 49900],
        ['499.9', 'EUR', 49990],
        ['0,29', 'EUR', 29],
        ['1.1', 'EUR', 110],
        ['1,299.00', 'EUR', 129900],
        ['1.299,00', 'EUR', 129900],
        ['1.299', 'EUR', 129900],
        ['1 299,95', 'EUR', 129995],
        ['1.234.567,8', 'EUR', 123456780],
        ['49,990', 'JPY', 49990],
        ['12.500', 'KWD', 12500],
        ['1,234,567', 'KWD', 1234567000],
        ['1,299.5', 'KWD', 1299500],
    ];

    for (const [text, currency, minor] of prices) {
        assert.equal(parsePrice(text, currency), minor, `${text} ${currency}`);
    }

    for (const text of [
        '',
        '0',
        '0.00',
        '-5',
        '1.2.3',
        '499.123',
        'x',
        '1e3',
        '9999999999',
    ]) {
        const known = text === '499.123' ? 49912300 : undefined;
        assert.equal(parsePrice(text, 'EUR'), known, text);
    }

    assert.equal(parsePrice('49.9', 'JPY'), undefined);
    assert.equal(parsePrice('5', 'XXX'), undefined);
});

await test('a price is written the way it is read', () => {
    const { ...currencies } = JSON.parse(
        readFileSync('resources/js/editor/model/currencies.json', 'utf8'),
    );

    for (const currency of Object.keys(currencies)) {
        for (const price of [1, 29, 100, 129990, 1234567, 99_999_999_999]) {
            const text = priceText(price, currency);
            assert.equal(
                parsePrice(text, currency),
                price,
                `${text} ${currency}`,
            );
        }
    }

    assert.equal(priceText(129990, 'EUR'), '1299.90');
    assert.equal(priceText(5, 'EUR'), '0.05');
    assert.equal(priceText(null, null), '');
});

await test('a typed size is in centimetres and stored in millimetres', () => {
    assert.equal(parseProductSize('200'), 2000);
    assert.equal(parseProductSize('92,5'), 925);
    assert.equal(parseProductSize('5'), 50);
    assert.equal(parseProductSize('0.9 m'), 900);
    assert.equal(parseProductSize('850mm'), 850);
    assert.equal(parseProductSize('2000'), 20000);

    for (const text of ['', '0', '2001', 'wide', '-5']) {
        assert.equal(parseProductSize(text), undefined, text);
    }

    for (const size of [1, 925, 2000, 20000]) {
        assert.equal(parseProductSize(productSizeText(size)), size);
    }

    assert.equal(productSizeText(null), '');
});

await test('three sizes have six orders and the usual one comes first', () => {
    const orders = ordersOf(['width', 'depth', 'height']);

    assert.deepEqual(orders[0], ['width', 'depth', 'height']);
    assert.equal(new Set(orders.map(String)).size, 6);
    assert.deepEqual(ordersOf(['width', 'depth']), [
        ['width', 'depth'],
        ['depth', 'width'],
    ]);
});
