import assert from 'node:assert/strict';
import test from 'node:test';
import { shallowRef } from 'vue';
import limits from '../../resources/js/editor/model/limits.json' with { type: 'json' };
import {
    dismiss,
    openWarnings,
} from '../../resources/js/editor/model/warnings.ts';
import { createFitChecks } from '../../resources/js/editor/store/fitChecks.ts';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import { warningText } from '../../resources/js/editor/warningTexts.ts';
import { freeze, itemOf, ROOM } from './plans.mjs';

const ITEMS = freeze([
    itemOf({ id: 'a', x: 1000, y: 1000 }),
    itemOf({ id: 'b', x: 1300, y: 1000 }),
    itemOf({ id: 'c', x: 3000, y: 0 }),
]);

/** The store without what talks to the server. */
function open(items = ITEMS, dismissals = []) {
    const refs = {
        plan: shallowRef(ROOM),
        items: shallowRef(items),
        dismissals: shallowRef(dismissals),
    };
    const history = createHistory(
        { plan: ROOM, items, dismissals },
        (current) => {
            for (const key of Object.keys(refs)) {
                refs[key].value = freeze(current[key]);
            }
        },
    );
    const fitChecks = createFitChecks({ ...refs, run: history.run });

    return {
        ...refs,
        ...history,
        fitChecks,
        kinds: () => fitChecks.warnings.value.map(({ kind }) => kind),
        change: (id, change, group) =>
            history.run(
                (home) => ({
                    items: home.items.map((item) =>
                        item.id === id ? { ...item, ...change } : item,
                    ),
                }),
                group,
            ),
    };
}

await test('the warnings follow every step of a drag', () => {
    const home = open();
    const drag = Symbol('drag');

    assert.deepEqual(home.kinds(), ['items_overlap', 'item_overlaps_wall']);
    home.change('b', { x: 1700 }, drag);
    assert.deepEqual(home.kinds(), ['item_overlaps_wall']);
    home.change('b', { x: 1500 }, drag);
    assert.deepEqual(home.kinds(), ['items_overlap', 'item_overlaps_wall']);
});

await test('a dismissed warning stays away until one of its items moves', () => {
    for (const change of [
        { id: 'a', x: 1010 },
        { id: 'b', y: 990 },
        { id: 'b', rotation: 15 },
        { id: 'a', width: 700 },
        { id: 'a', elevation: 100 },
    ]) {
        const home = open();

        home.fitChecks.dismiss(home.fitChecks.warnings.value[0]);
        assert.deepEqual(home.kinds(), ['item_overlaps_wall']);

        // Something else that moves does not matter.
        home.change('c', { x: 3100 });
        assert.deepEqual(home.kinds(), ['item_overlaps_wall']);

        const { id, ...changes } = change;

        home.change(id, changes);
        assert.deepEqual(home.kinds(), ['items_overlap', 'item_overlaps_wall']);
    }
});

await test('undo and redo cover dismissing', () => {
    const home = open();

    home.fitChecks.dismiss(home.fitChecks.warnings.value[1]);
    assert.deepEqual(home.kinds(), ['items_overlap']);
    home.undo();
    assert.deepEqual(home.kinds(), ['items_overlap', 'item_overlaps_wall']);
    home.redo();
    assert.deepEqual(home.kinds(), ['items_overlap']);
});

await test('what is stored is the kind, the ids and the space of the items', () => {
    const home = open();

    home.fitChecks.dismiss(home.fitChecks.warnings.value[0]);
    assert.deepEqual(
        home.dismissals.value.map(({ places, ...rest }) => ({
            ...rest,
            places: places.map(({ id, x }) => [id, x]),
        })),
        [
            {
                kind: 'items_overlap',
                ids: ['a', 'b'],
                places: [
                    ['a', 1000],
                    ['b', 1300],
                ],
            },
        ],
    );
    assert.deepEqual(Object.keys(home.dismissals.value[0].places[0]), [
        'id',
        'x',
        'y',
        'rotation',
        'width',
        'depth',
        'height',
        'elevation',
    ]);
    // It counts again when the home is opened later, in any order.
    assert.equal(
        open(ITEMS.toReversed(), home.dismissals.value).kinds().length,
        1,
    );
});

await test('dismissing again replaces, and items that are gone are left out', () => {
    const home = open();

    home.fitChecks.dismiss(home.fitChecks.warnings.value[0]);
    home.change('a', { x: 1050 });
    home.fitChecks.dismiss(home.fitChecks.warnings.value[0]);
    assert.equal(home.dismissals.value.length, 1);

    home.run(({ items }) => ({ items: items.filter(({ id }) => id !== 'a') }));
    home.fitChecks.dismiss(home.fitChecks.warnings.value[0]);
    assert.deepEqual(
        home.dismissals.value.map(({ ids }) => ids),
        [['c']],
    );
});

await test('there are never more dismissals than the server accepts', () => {
    const many = Array.from({ length: limits.dismissals }, (_, index) => ({
        kind: 'item_overlaps_wall',
        ids: [`x${index}`],
        places: [],
    }));
    const warning = {
        kind: 'item_overlaps_wall',
        about: [{ kind: 'item', id: 'c' }],
        area: [],
    };
    const dismissals = dismiss(many, warning, ITEMS);

    assert.equal(dismissals.length, limits.dismissals);
    assert.deepEqual(dismissals.at(-1).ids, ['c']);
    assert.deepEqual(openWarnings([warning], dismissals, ITEMS), []);
});

await test('a warning is told in words', () => {
    const names = { a: 'Sofa', b: 'Table', c: 'Wardrobe' };

    assert.deepEqual(
        open().fitChecks.warnings.value.map((warning) =>
            warningText(warning, ({ id }) => names[id]),
        ),
        ['Sofa overlaps Table', 'Wardrobe overlaps the wall'],
    );
});
