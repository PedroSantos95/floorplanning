import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { heldItems } from '../../resources/js/editor/model/itemSize.ts';
import { freePlace } from '../../resources/js/editor/model/freePlace.ts';
import {
    footprintOf,
    overlapDepth,
} from '../../resources/js/editor/model/footprint.ts';
import {
    categoriesOf,
    differenceInShape,
    matchProduct,
} from '../../resources/js/editor/model/matchProduct.ts';
import { formatPrice } from '../../resources/js/editor/model/product.ts';
import {
    mainColour,
    namedColour,
} from '../../resources/js/editor/model/productColour.ts';
import {
    changeModel,
    itemLooks,
    newProductItem,
    resetSizes,
} from '../../resources/js/editor/model/productItem.ts';
import { createProductList } from '../../resources/js/editor/store/productList.ts';
import { EMPTY, itemOf, ROOM } from './plans.mjs';

const read = (path) =>
    JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const LIBRARY = read('../../resources/library/catalogue.json').models;
const MODELS = new Map(LIBRARY.map((model) => [model.id, model]));

const productOf = (name, [width, depth, height], change = {}) => ({
    id: 7,
    name,
    width,
    depth,
    height,
    category: null,
    aiCategory: null,
    colour: null,
    photoUrl: null,
    price: null,
    currency: null,
    ...change,
});
const matched = (...product) => matchProduct(productOf(...product), LIBRARY);

await test('the nearest model of the right kind is found', () => {
    const three = matched('Harbour 3-seat sofa', [2150, 925, 830]);
    const two = matched('Harbour 2-seat sofa', [1580, 900, 820]);

    assert.equal(three.model.category, 'sofa');
    assert.equal(two.model.id, 'sofa-two-seat');
    assert.notEqual(three.model.id, two.model.id);
    assert.equal(three.reason.result, 'nearest');
    assert.equal(three.reason.source, 'name');

    for (const name of ['Armoire', 'Oak closet', 'PAX Wardrobe', 'ARMOIRES']) {
        const { model } = matched(name, [1200, 600, 2100]);

        assert.equal(model.category, 'wardrobe', name);
    }
});

await test('the nearest model that cannot have the size is passed over', () => {
    const size = [2600, 950, 850];
    const { model, reason } = matched('Sofa', size);
    const [first] = reason.candidates;
    const differences = reason.candidates.map(({ difference }) => difference);

    assert.deepEqual(
        differences,
        differences.toSorted((a, b) => a - b),
    );
    assert.equal(reason.candidates.find(({ fits }) => fits).model.id, model.id);
    assert.ok(size[0] >= model.limits.width.min);
    assert.ok(size[0] <= model.limits.width.max);
    assert.ok(first);
});

await test('a product without a kind or outside every limit is a box', () => {
    const unknown = matched('Zorblax 3000', [700, 700, 700]);

    assert.equal(unknown.model.id, 'box');
    assert.equal(unknown.reason.result, 'no_category');
    assert.deepEqual(unknown.reason.candidates, []);

    const huge = matched('Wardrobe', [6000, 600, 2100]);

    assert.equal(huge.model.id, 'box');
    assert.equal(huge.reason.result, 'no_size');
    assert.ok(huge.reason.candidates.length > 0);
    assert.ok(huge.reason.candidates.every(({ fits }) => !fits));

    assert.equal(
        matchProduct(productOf('Zorblax', [1, 1, 1]), []).model,
        undefined,
    );
});

await test('the category comes from the AI, the name and then the shop', () => {
    const found = (name, category = null, aiCategory = null) => {
        const { categories, source } = categoriesOf({
            name,
            category,
            aiCategory,
        });

        return [categories.join(), source];
    };

    assert.deepEqual(found('Sofa', 'Sofas', 'bed'), ['bed', 'ai']);
    assert.deepEqual(found('Oak bed', 'Sofas'), ['bed', 'name']);
    assert.deepEqual(found('Harbour', 'Furniture > Sofas'), ['sofa', 'shop']);
    assert.deepEqual(found('Harbour', 'Garden'), ['', undefined]);
    // The last word is the thing, and a longer keyword wins from a shorter.
    assert.deepEqual(found('Desk lamp')[0], 'table-lamp');
    assert.deepEqual(found('Harbour sofa bed')[0], 'sofa');
    assert.deepEqual(found('Bed with shelf')[0], 'bed');
    assert.deepEqual(found('Armchair')[0], 'armchair');
    // The shop says which kind of table it is.
    assert.deepEqual(found('Table', 'Coffee tables')[0], 'coffee-table');
    // A word inside another word is not that word.
    assert.deepEqual(found('Bedrock')[0], '');
});

await test('the difference is about proportions and not about size', () => {
    const size = (width, depth, height) => ({ width, depth, height });

    assert.ok(differenceInShape(size(1, 2, 3), size(10, 20, 30)) < 1e-9);
    assert.ok(
        Math.abs(
            differenceInShape(size(2, 1, 1), size(1, 1, 1)) -
                differenceInShape(size(1, 1, 1), size(2, 1, 1)),
        ) < 1e-9,
    );
});

await test('the keywords are in the categories of the library', () => {
    const words = read(
        '../../resources/js/editor/model/productCategories.json',
    );

    assert.deepEqual(
        [...new Set(LIBRARY.map(({ category }) => category))].filter(
            (category) => !(category in words),
        ),
        [],
    );
});

await test('the words of a shop become a colour', () => {
    assert.equal(namedColour(null), undefined);
    assert.equal(namedColour('Gunnared 2.0'), undefined);
    assert.match(namedColour('Ocean blue'), /^#[0-9a-f]{6}$/);
    assert.equal(namedColour('BLUE'), namedColour('blue'));
    assert.notEqual(namedColour('Dark blue'), namedColour('Blue'));
    assert.equal(namedColour('Blue/white'), namedColour('Blue'));
    // Not something of the prototype.
    assert.equal(namedColour('constructor'), undefined);
});

await test('the main colour of a photo ignores its background', () => {
    const pixels = (...groups) =>
        groups.flatMap(([count, ...pixel]) => Array(count).fill(pixel).flat());

    assert.equal(
        mainColour(
            pixels(
                [700, 255, 255, 255, 255],
                [200, 32, 80, 144, 255],
                [100, 120, 70, 40, 255],
            ),
        ),
        '#205090',
    );
    // Transparent pixels are no black ones.
    assert.equal(
        mainColour(pixels([90, 0, 0, 0, 0], [10, 200, 30, 30, 255])),
        '#c81e1e',
    );
    assert.equal(
        mainColour(pixels([100, 250, 250, 250, 255])),
        namedColour('white'),
    );
    assert.equal(mainColour([]), undefined);
});

await test('an item has the exact size of its product, also as a box', () => {
    const product = productOf('Wardrobe', [3333, 617, 3777]);
    const item = newProductItem(product, LIBRARY, '#1f4e8c', 'new');

    assert.deepEqual(
        [item.libraryModelId, item.width, item.depth, item.height],
        ['box', 3333, 617, 3777],
    );
    assert.deepEqual([item.productId, item.colour], [7, '#1f4e8c']);
    assert.deepEqual(heldItems([item], MODELS), [item]);
    assert.ok(
        !('colour' in newProductItem(product, LIBRARY, undefined, 'new')),
    );
    assert.equal(newProductItem(product, [], undefined, 'new'), undefined);
    assert.ok(!('modelSource' in item));

    // A product that has its custom model shows it everywhere at once.
    const built = { ...product, customModel: { parts: [], top: [] } };
    assert.deepEqual(newProductItem(built, LIBRARY, '#1f4e8c', 'new'), {
        ...item,
        modelSource: 'custom',
    });

    const lamp = productOf('Ceiling lamp', [6000, 3000, 2500]);

    assert.equal(
        newProductItem(lamp, LIBRARY, undefined, 'a').mount,
        'ceiling',
    );
});

await test('narrower limits never change the size of a product', () => {
    const sofa = MODELS.get('sofa-two-seat');
    const wide = {
        width: sofa.limits.width.max + 100,
        depth: 900,
        height: 820,
    };
    const item = itemOf({ libraryModelId: sofa.id, ...wide });
    const [held] = heldItems([item], MODELS);
    const [kept] = heldItems([{ ...item, productId: 7 }], MODELS);

    assert.equal(held.width, sofa.limits.width.max);
    assert.deepEqual([kept.libraryModelId, kept.width], ['box', wide.width]);
});

await test('another model keeps the size, the product and the colour', () => {
    const product = productOf('Sofa', [1580, 900, 820]);
    const items = [newProductItem(product, LIBRARY, '#1f4e8c', 'a')];
    const [box] = changeModel(items, 'a', MODELS.get('box'));

    assert.deepEqual(box, { ...items[0], libraryModelId: 'box' });
    assert.deepEqual(
        changeModel([box], 'a', MODELS.get('sofa-two-seat')),
        items,
    );
    // One that cannot have the size changes nothing.
    assert.equal(changeModel(items, 'a', MODELS.get('fridge-small')), items);
    assert.equal(changeModel(items, 'b', MODELS.get('box')), items);
});

await test('the size goes back to the product, or else to the model', () => {
    const product = productOf('Sofa', [1580, 900, 820]);
    const products = new Map([[7, product]]);
    const reset = (item, known = products) =>
        resetSizes([item], new Set([item.id]), MODELS, known)[0];
    const item = {
        ...newProductItem(product, LIBRARY, undefined, 'a'),
        width: 1900,
    };

    assert.deepEqual(reset(item), { ...item, width: 1580 });
    // The product is deleted.
    assert.equal(reset(item, new Map()).width, 1600);

    // It was made larger, and then another model was chosen that cannot be as
    // small as the product.
    const other = { ...item, libraryModelId: 'sofa-three-seat', width: 2200 };
    const back = reset(other);

    assert.equal(back.width, 1580);
    assert.equal(
        back.libraryModelId,
        MODELS.get('sofa-three-seat').limits.width.min > 1580
            ? 'box'
            : 'sofa-three-seat',
    );
});

await test('items look like their product, until it is deleted', () => {
    let products = new Map([
        [7, productOf('Harbour', [1, 1, 1], { photoUrl: '/photo' })],
    ]);
    const looks = itemLooks(LIBRARY, () => products);
    const box = itemOf({ libraryModelId: 'box', productId: 7 });
    const sofa = {
        ...box,
        libraryModelId: 'sofa-two-seat',
        colour: '#1f4e8c',
    };
    const plant = LIBRARY.find(({ category }) => category === 'plant');

    assert.equal(plant.tintable, false);
    assert.equal(looks.nameOf(box), 'Harbour');
    assert.equal(looks.photoOf(box), '/photo');
    assert.equal(looks.photoOf(sofa), undefined);
    assert.equal(looks.tintOf(sofa), '#1f4e8c');
    assert.equal(
        looks.tintOf({ ...sofa, libraryModelId: plant.id }),
        undefined,
    );

    products = new Map();
    assert.equal(looks.nameOf(sofa), MODELS.get('sofa-two-seat').name);
    assert.equal(looks.photoOf(box), undefined);
    assert.equal(looks.tintOf(sofa), '#1f4e8c');
});

await test('a placed item goes to a free place in the room', () => {
    const near = { x: 2100, y: 1750 };
    const item = itemOf({ id: 'new', width: 1600, depth: 900 });
    const other = itemOf({ id: 'old', ...near, width: 1600, depth: 900 });
    const placeOf = (...args) => ({ ...item, ...freePlace(item, ...args) });

    assert.deepEqual(freePlace(item, ROOM, [], near), near);

    const beside = placeOf(ROOM, [other], near);

    assert.ok(overlapDepth(beside, other) <= 0);
    assert.ok(
        footprintOf(beside).every(
            ({ x, y }) => x >= 0 && x <= 4200 && y >= 0 && y <= 3500,
        ),
    );
    // From outside it goes into the room.
    const inside = placeOf(ROOM, [], { x: 9000, y: 9000 });

    assert.ok(inside.x < 4200 && inside.y < 3500);
    // Without a room, or without space, it is placed all the same.
    assert.deepEqual(freePlace(item, EMPTY, [], near), near);
    assert.deepEqual(freePlace(item, EMPTY, [], undefined), { x: 0, y: 0 });
    assert.deepEqual(freePlace({ ...item, width: 9000 }, ROOM, [], near), near);
});

await test('a list of products knows each colour and looks once', async () => {
    const seen = [];
    const changes = [];
    const list = createProductList([productOf('A', [1, 1, 1])], {
        onChange: (products) => changes.push(products.map(({ id }) => id)),
        colourOfPhoto: async (url) => {
            seen.push(url);

            return '#123456';
        },
    });
    const photo = productOf('B', [1, 1, 1], { id: 8, photoUrl: '/b' });

    assert.equal(list.colourOf(photo), undefined);
    assert.equal(await list.findColour(photo), '#123456');
    assert.equal(await list.findColour(photo), '#123456');
    assert.equal(list.colourOf(photo), '#123456');
    assert.deepEqual(seen, ['/b']);

    // What the shop calls it comes before the photo.
    const named = { ...photo, colour: 'Blue', photoUrl: '/c' };

    assert.equal(await list.findColour(named), namedColour('Blue'));
    assert.deepEqual(seen, ['/b']);
    assert.equal(await list.findColour(productOf('C', [1, 1, 1])), undefined);

    list.put(photo);
    list.put({ ...photo, name: 'New name' });
    assert.equal(list.byId.value.get(8).name, 'New name');
    list.remove(7);
    assert.deepEqual(changes, [[8, 7], [8, 7], [8]]);
});

await test('a price is written with the decimals of its currency', () => {
    assert.equal(formatPrice(129990, 'EUR'), '€1,299.90');
    assert.equal(formatPrice(129990, 'JPY').replace(/\s/g, ''), '¥129,990');
});
