import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { shallowRef } from 'vue';
import limits from '../../resources/js/editor/model/limits.json' with { type: 'json' };
import {
    dismiss,
    openWarnings,
} from '../../resources/js/editor/model/warnings.ts';
import { addMeasurement } from '../../resources/js/editor/model/measurements.ts';
import { createFitChecks } from '../../resources/js/editor/store/fitChecks.ts';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import { warningText } from '../../resources/js/editor/warningTexts.ts';
import { freeze, itemOf, ROOM, withOpenings } from './plans.mjs';

const ITEMS = freeze([
    itemOf({ id: 'a', x: 1000, y: 1000 }),
    itemOf({ id: 'b', x: 1300, y: 1000 }),
    itemOf({ id: 'c', x: 3000, y: 0 }),
]);

const SETTINGS = { wallThickness: 100, wallHeight: 2500, walkwayWidth: 600 };

/** The store without what talks to the server, and without a pointer. */
function open(items = ITEMS, dismissals = [], plan = ROOM, pointers) {
    const refs = {
        plan: shallowRef(plan),
        items: shallowRef(items),
        settings: shallowRef(SETTINGS),
        dismissals: shallowRef(dismissals),
    };
    const history = createHistory(
        { plan, items, settings: SETTINGS, dismissals },
        (current) => {
            for (const key of Object.keys(refs)) {
                refs[key].value = freeze(current[key]);
            }
        },
    );
    const fitChecks = createFitChecks(
        { ...refs, models: new Map(), run: history.run },
        pointers,
    );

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

// Doors and walkways, which wait until nobody is dragging

const BEDROOM = freeze({
    ...withOpenings(ROOM, { type: 'door', offset: 700 }),
    rooms: [{ id: 'r0', x: 2100, y: 1750, name: 'bedroom' }],
});
/** Across the room, with a gap of 550 to the wall on the right. */
const BED = itemOf({
    id: 'bed',
    x: 1825,
    y: 1900,
    width: 3550,
    depth: 900,
});
/** In the swing of the door, and clear of the bed. */
const BOX = itemOf({ id: 'box', x: 600, y: 700, width: 300, depth: 300 });

/** A home with a pointer. `settle` waits until the checks have run. */
async function walk(context, items, dismissals, plan = BEDROOM) {
    const pointers = new EventTarget();
    const home = open(freeze(items), dismissals, plan, pointers);

    context.after(() => home.fitChecks.dispose());

    const settle = () => wait(90);

    await settle();

    return {
        ...home,
        settle,
        pointer: (type, buttons = 0) =>
            pointers.dispatchEvent(Object.assign(new Event(type), { buttons })),
        dismissFirst: () =>
            home.fitChecks.dismiss(home.fitChecks.warnings.value[0]),
    };
}

const PART = 'floor_cannot_be_reached';
const DOOR = 'item_blocks_door';

await test('walkways wait until the pointer is let go', async (context) => {
    const home = await walk(context, [BED]);
    const drag = Symbol('drag');

    assert.deepEqual(home.kinds(), [PART]);

    const { reach } = home.fitChecks;
    const before = reach.value;

    home.pointer('pointerdown', 1);

    for (const x of [1800, 1775, 1750, 1725]) {
        home.change('bed', { x }, drag);
        home.pointer('pointermove', 1);
        await wait(40);
        assert.equal(reach.value, before);
    }

    // Also when the pointer rests in the middle of the drag.
    await home.settle();
    assert.equal(reach.value, before);
    assert.deepEqual(home.kinds(), ['item_overlaps_wall', PART]);

    home.pointer('pointerup');
    await home.settle();
    assert.deepEqual(home.kinds(), ['item_overlaps_wall']);

    // Undo and typing need no pointer.
    home.undo();
    await home.settle();
    assert.deepEqual(home.kinds(), [PART]);
});

await test('a release that was not seen does not stop the checks', async (context) => {
    const home = await walk(context, [BED]);

    home.pointer('pointerdown', 1);
    home.change('bed', { x: 1725 });
    await home.settle();
    assert.ok(home.kinds().includes(PART));
    home.pointer('pointermove', 0);
    await home.settle();
    assert.ok(!home.kinds().includes(PART));
});

await test('the sun does not start the checks', async (context) => {
    const home = await walk(context, [BED]);
    const before = home.fitChecks.reach.value;

    home.run(({ plan }) => ({ plan: { ...plan, sun: { northDeg: 90 } } }));
    await home.settle();
    assert.equal(home.fitChecks.reach.value, before);
});

await test('an item that is removed takes its warning along at once', async (context) => {
    const home = await walk(context, [BOX]);

    assert.deepEqual(home.kinds(), [DOOR]);
    home.run(() => ({ items: [] }));
    assert.deepEqual(home.kinds(), []);
});

await test('the walkway width is a step in undo and redo', async (context) => {
    const home = await walk(context, [{ ...BED, x: 1725 }]);

    assert.ok(!home.kinds().includes(PART));
    assert.equal(home.fitChecks.setWalkwayWidth(900), true);
    await home.settle();
    assert.ok(home.kinds().includes(PART));
    home.undo();
    assert.equal(home.settings.value.walkwayWidth, 600);
    await home.settle();
    assert.ok(!home.kinds().includes(PART));
    home.redo();
    await home.settle();
    assert.ok(home.kinds().includes(PART));

    // The same width is no step, and one that is not allowed is refused.
    home.fitChecks.setWalkwayWidth(900);
    home.undo();
    assert.equal(home.settings.value.walkwayWidth, 600);

    for (const width of [
        limits.walkwayWidth.min - 1,
        limits.walkwayWidth.max + 1,
    ]) {
        assert.equal(home.fitChecks.setWalkwayWidth(width), false);
    }

    assert.equal(home.settings.value.walkwayWidth, 600);
});

/** Whether a dismissed warning is back after a change. */
async function comesBack(context, items, kind, change) {
    const home = await walk(context, items);

    assert.deepEqual(home.kinds(), [kind]);
    home.dismissFirst();
    assert.deepEqual(home.kinds(), []);
    change(home);
    await home.settle();

    return home.kinds().includes(kind);
}

const changeDoor = (change) => (home) =>
    home.run(({ plan }) => ({
        plan: {
            ...plan,
            openings: [{ ...plan.openings[0], ...change }],
        },
    }));

await test('a dismissed walkway comes back when its floor changes', async (context) => {
    const chair = itemOf({ id: 'chair', x: 2000, y: 350, width: 400 });
    const back = (change) => comesBack(context, [BED, chair], PART, change);

    const results = await Promise.all([
        back((home) => home.change('bed', { y: 1800 })),
        back((home) => home.change('chair', { y: 3000 })),
        back((home) => home.fitChecks.setWalkwayWidth(700)),
        back(changeDoor({ offset: 900 })),
        back((home) =>
            home.run(({ plan }) => ({
                plan: {
                    ...plan,
                    vertices: plan.vertices.map((corner) =>
                        corner.y === 3500 ? { ...corner, y: 3700 } : corner,
                    ),
                },
            })),
        ),
        // The chair stays on the side of the door, and a name is only a name.
        back((home) => home.change('chair', { x: 2100 })),
        back((home) =>
            home.run(({ plan }) => ({
                plan: {
                    ...plan,
                    rooms: [{ ...plan.rooms[0], name: 'guest room' }],
                },
            })),
        ),
    ]);

    assert.deepEqual(results, [true, true, true, true, true, false, false]);
});

await test('a dismissed blocked door comes back when the door changes', async (context) => {
    const back = (change) => comesBack(context, [BOX], DOOR, change);

    assert.deepEqual(
        await Promise.all([
            back((home) => home.change('box', { x: 610 })),
            back(changeDoor({ width: 900 })),
            back(changeDoor({ hinge: 'right' })),
            back((home) => home.fitChecks.setWalkwayWidth(700)),
        ]),
        [true, true, true, false],
    );
});

await test('a room that cannot be entered comes back when another item blocks it', async (context) => {
    const ENTERED = 'room_cannot_be_entered';
    const inside = itemOf({ id: 'a', x: 700, y: 360, width: 1600 });
    // It stands outside, so the floor of the room stays the same.
    const outside = { ...inside, id: 'b', y: -360 };
    const home = await walk(context, [outside]);

    assert.deepEqual(home.kinds(), [ENTERED]);
    home.dismissFirst();
    assert.deepEqual(home.kinds(), []);
    home.change('b', { x: 710 });
    await home.settle();
    assert.deepEqual(home.kinds(), [ENTERED]);

    home.dismissFirst();
    home.run(() => ({ items: [inside] }));
    await home.settle();
    assert.ok(home.kinds().includes(ENTERED));
});

await test('a dismissed walkway is still dismissed after a reload, and undone', async (context) => {
    const home = await walk(context, [BED]);

    home.dismissFirst();

    const [stored] = home.dismissals.value;

    assert.match(stored.state, /^[0-9a-z]{1,16}$/);
    assert.deepEqual(stored.places, []);
    assert.equal(stored.ids.length, 4);

    const reopened = await walk(
        context,
        [BED],
        JSON.parse(JSON.stringify(home.dismissals.value)),
    );

    assert.deepEqual(reopened.kinds(), []);
    home.undo();
    assert.deepEqual(home.kinds(), [PART]);
    home.redo();
    assert.deepEqual(home.kinds(), []);
});

await test('doors and rooms are told in words, with and without a name', () => {
    const words = (kind, roomName) =>
        warningText(
            {
                kind,
                about: [
                    { kind: 'item', id: 'a' },
                    { kind: 'opening', id: 'o0' },
                ],
                area: [],
                roomName,
            },
            ({ id }) => ({ a: 'Wardrobe' })[id] ?? '',
        );

    for (const [kind, named, unnamed] of [
        [DOOR, 'Wardrobe blocks the bedroom door', 'Wardrobe blocks a door'],
        ['room_has_no_door', 'The bedroom has no door', 'A room has no door'],
        [
            'room_cannot_be_entered',
            'The bedroom cannot be entered',
            'A room cannot be entered',
        ],
        [
            PART,
            'Part of the bedroom cannot be reached',
            'Part of a room cannot be reached',
        ],
    ]) {
        assert.equal(words(kind, 'bedroom'), named);
        assert.equal(words(kind), unnamed);
    }
});

await test('a measurement changes neither the warnings nor the reachable floor', async () => {
    const home = open(
        [itemOf({ id: 'a', x: 1000, y: 1000 })],
        [],
        withOpenings(ROOM, { type: 'door', offset: 1000 }),
    );

    home.run(({ items }) => ({ items: [...items] }));
    await new Promise((done) => setTimeout(done, 100));

    const { reach, warnings } = home.fitChecks;
    const before = [reach.value, warnings.value];

    assert.equal(reach.value.length, 1);
    home.run(({ plan }) =>
        addMeasurement(plan, { x: 1000, y: 50 }, { x: 1000, y: 3450 }),
    );
    await new Promise((done) => setTimeout(done, 100));
    assert.equal(home.plan.value.measurements.length, 1);
    // Not even worked out again.
    assert.equal(reach.value, before[0]);
    assert.deepEqual(warnings.value, before[1]);
});
