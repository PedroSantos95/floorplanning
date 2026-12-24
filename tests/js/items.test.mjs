import assert from 'node:assert/strict';
import test from 'node:test';
import {
    addItems,
    copiesBeside,
    moveItems,
    placeItem,
    removeItems,
    turnItems,
} from '../../resources/js/editor/model/editItems.ts';
import {
    angleBetween,
    footprintOf,
    fromBelow,
    frontOf,
    inItem,
    normalRotation,
    onPlan,
    turnHandle,
} from '../../resources/js/editor/model/footprint.ts';
import { newItem } from '../../resources/js/editor/model/items.ts';
import { itemAt } from '../../resources/js/editor/model/outline.ts';
import {
    parseDegrees,
    parsePosition,
} from '../../resources/js/editor/model/length.ts';
import limits from '../../resources/js/editor/model/limits.json' with { type: 'json' };
import {
    findAt,
    findInside,
    moveSelected,
    removeSelected,
} from '../../resources/js/editor/model/selection.ts';
import {
    nameInItem,
    takenByItems,
    visibleName,
} from '../../resources/js/editor/view2d/itemNames.ts';
import {
    labelBounds,
    roomLabels,
} from '../../resources/js/editor/view2d/roomLabels.ts';
import { roomsOf } from '../../resources/js/editor/model/rooms.ts';
import { freeze, itemOf, ROOM, wallsOf, withOpenings } from './plans.mjs';

const rounded = (points) =>
    points.map(({ x, y }) => [Math.round(x) || 0, Math.round(y) || 0]);
const placesOf = (items) => items.map(({ x, y, rotation }) => [x, y, rotation]);
const ids = (...list) => new Set(list);
/** Without the library every item is a rectangle. */
const NONE = new Map();

await test('a new item has the size and the mount of its model', () => {
    const model = {
        id: 'lamp',
        name: 'Lamp',
        width: 420,
        depth: 400,
        height: 900,
        mount: 'ceiling',
        tintable: true,
    };

    assert.deepEqual(newItem(model, 'i1'), {
        id: 'i1',
        libraryModelId: 'lamp',
        x: 0,
        y: 0,
        rotation: 0,
        width: 420,
        depth: 400,
        height: 900,
        elevation: 0,
        mount: 'ceiling',
    });
});

await test('a footprint turns clockwise around its centre', () => {
    const item = itemOf({ x: 1000, y: 2000, width: 1600, depth: 900 });

    // Back left, back right, front right, front left.
    assert.deepEqual(rounded(footprintOf(item)), [
        [200, 1550],
        [1800, 1550],
        [1800, 2450],
        [200, 2450],
    ]);
    // The back left corner of before is now at the top right.
    assert.deepEqual(rounded(footprintOf({ ...item, rotation: 90 })), [
        [1450, 1200],
        [1450, 2800],
        [550, 2800],
        [550, 1200],
    ]);

    const corners = footprintOf({ ...item, rotation: 37 });

    corners.forEach(({ x, y }) => {
        const away = Math.hypot(x - 1000, y - 2000);

        assert.ok(Math.abs(away - Math.hypot(800, 450)) < 1e-6);
    });
    // Worked out by hand: (-800, -450) turned by 37 degrees.
    assert.deepEqual(rounded(corners)[0], [
        Math.round(1000 - 800 * 0.79864 + 450 * 0.60182),
        Math.round(2000 - 800 * 0.60182 - 450 * 0.79864),
    ]);
});

await test('the front faces down, left, up and right as it turns', () => {
    assert.deepEqual(
        rounded([0, 90, 180, 270].map((rotation) => frontOf({ rotation }))),
        [
            [0, 1],
            [-1, 0],
            [0, -1],
            [1, 0],
        ],
    );
});

await test('a point goes to the item and back', () => {
    const item = itemOf({ x: 300, y: -200, rotation: 211.5 });
    const point = { x: 1234, y: 567 };
    const back = onPlan(item, inItem(item, point));

    assert.ok(Math.hypot(back.x - point.x, back.y - point.y) < 1e-6);
});

await test('rotations stay from 0 up to 360', () => {
    assert.deepEqual(
        [0, 360, -90, 725, 359.96, -0.01, 37.25, 22.5].map(normalRotation),
        [0, 0, 270, 5, 0, 0, 37.3, 22.5],
    );
});

await test('an item is hit inside its turned footprint only', () => {
    const item = itemOf({ width: 2000, depth: 400, rotation: 45 });

    assert.equal(itemAt([item], { x: 600, y: 600 }, NONE)?.id, item.id);
    assert.equal(itemAt([item], { x: 600, y: -600 }, NONE), undefined);
    // Far away even a small item can be hit.
    const lamp = itemOf({ width: 100, depth: 100 });

    assert.equal(itemAt([lamp], { x: 90, y: 0 }, NONE), undefined);
    assert.equal(itemAt([lamp], { x: 90, y: 0 }, NONE, 100)?.id, lamp.id);
});

await test('rugs lie below, lamps hang above and small things are on top', () => {
    const table = itemOf({ id: 'table', width: 1600, depth: 900 });
    const chair = itemOf({ id: 'chair', width: 450, depth: 520 });
    const rug = itemOf({ id: 'rug', width: 300, depth: 300, height: 10 });
    const hanging = itemOf({
        id: 'hanging',
        width: 2000,
        depth: 2000,
        mount: 'ceiling',
    });

    assert.deepEqual(
        fromBelow([hanging, chair, table, rug]).map(({ id }) => id),
        ['rug', 'table', 'chair', 'hanging'],
    );
    assert.equal(
        itemAt([chair, table, rug], { x: 0, y: 0 }, NONE)?.id,
        'chair',
    );
});

await test('the handle is behind the back and turns the item with it', () => {
    const item = itemOf({ x: 100, y: 100, depth: 600 });

    assert.deepEqual(rounded([turnHandle(item, 200)]), [[100, -400]]);
    assert.deepEqual(rounded([turnHandle({ ...item, rotation: 90 }, 200)]), [
        [600, 100],
    ]);
    // From straight above to the right is a quarter turn clockwise.
    assert.equal(
        angleBetween(item, { x: 100, y: -400 }, { x: 600, y: 100 }),
        90,
    );
});

await test('items move, and an unchanged list stays the same', () => {
    const items = freeze([
        itemOf({ id: 'a', x: 10, y: 20 }),
        itemOf({ id: 'b', x: 500 }),
    ]);

    assert.deepEqual(
        placesOf(moveItems(items, ids('a'), { x: 5.4, y: -20 }).items),
        [
            [15, 0, 0],
            [500, 0, 0],
        ],
    );
    assert.equal(moveItems(items, ids('a'), { x: 0, y: 0 }).items, items);
    assert.equal(moveItems(items, ids(), { x: 9, y: 0 }).items, items);
    assert.equal(removeItems(items, ids('other')), items);
    assert.equal(placeItem(items, 'a', { x: 10, rotation: 360 }).items, items);
    assert.deepEqual(
        placesOf(placeItem(items, 'a', { rotation: -30 }).items)[0],
        [10, 20, 330],
    );
    assert.deepEqual(moveItems(items, ids('b'), { x: 499_501, y: 0 }), {
        refused: 'outside',
    });
});

await test('a group turns around its middle and one item on the spot', () => {
    const items = [
        itemOf({ id: 'a', x: 0, y: 0, width: 1000, depth: 1000 }),
        itemOf({ id: 'b', x: 2000, y: 0, width: 1000, depth: 1000 }),
    ];

    assert.deepEqual(placesOf(turnItems(items, ids('a', 'b'), 90).items), [
        [1000, -1000, 90],
        [1000, 1000, 90],
    ]);
    assert.deepEqual(placesOf(turnItems(items, ids('b'), 90).items), [
        [0, 0, 0],
        [2000, 0, 90],
    ]);
});

await test('copies go beside the originals and never over the limit', () => {
    const item = itemOf({ id: 'a', x: 100, width: 1600, depth: 900 });
    let next = 0;
    const newId = () => `n${++next}`;

    assert.deepEqual(
        copiesBeside([item], 1, newId).map(({ id, x }) => [id, x]),
        [['n1', 1800]],
    );
    assert.equal(copiesBeside([item], 2, newId)[0].x, 3500);
    assert.equal(
        copiesBeside([{ ...item, rotation: 90 }], 1, newId)[0].x,
        1100,
    );

    const full = Array.from({ length: limits.items }, (_, index) => ({
        ...item,
        id: `i${index}`,
    }));

    assert.deepEqual(addItems(full, [item]), { refused: 'too_many_items' });
    assert.deepEqual(addItems([], [{ ...item, x: 500_001 }]), {
        refused: 'outside',
    });
    assert.equal(addItems(full.slice(1), [item]).items.length, limits.items);
});

await test('an item is found before what lies below it', () => {
    const sofa = itemOf({
        id: 'sofa',
        x: 2100,
        y: 400,
        width: 1600,
        depth: 900,
    });
    const home = { plan: ROOM, items: [sofa] };

    assert.deepEqual(findAt(home, { x: 2100, y: 400 }, 10, NONE), {
        kind: 'item',
        id: 'sofa',
    });
    assert.equal(findAt(home, { x: 600, y: 0 }, 10, NONE).kind, 'wall');
    assert.equal(findAt(home, { x: 2100, y: 2000 }, 10, NONE), undefined);
    // All of the turned item has to be inside the rectangle.
    const bounds = { minX: 1200, minY: -100, maxX: 3000, maxY: 900 };

    assert.equal(findInside(home, bounds, NONE).length, 1);
    assert.deepEqual(
        findInside(
            { ...home, items: [{ ...sofa, rotation: 90 }] },
            bounds,
            NONE,
        ),
        [],
    );
});

await test('walls, doors and items move and go together', () => {
    const plan = freeze(withOpenings(ROOM, { type: 'window', offset: 2000 }));
    const items = freeze([
        itemOf({ id: 'a', x: 1000, y: 1000 }),
        itemOf({ id: 'b', x: 3000, y: 1000 }),
    ]);
    const home = { plan, items };
    const all = plan.walls.map(({ id }) => ({ kind: 'wall', id }));
    const moved = moveSelected(home, [...all, { kind: 'item', id: 'a' }], {
        x: 100,
        y: 50,
    });

    assert.deepEqual(wallsOf(moved.plan)[0], [100, 50, 4300, 50]);
    assert.deepEqual(placesOf(moved.items), [
        [1100, 1050, 0],
        [3000, 1000, 0],
    ]);

    const only = moveSelected(home, [{ kind: 'item', id: 'a' }], {
        x: 100,
        y: 50,
    });

    // Without a change to the plan there is nothing to save there.
    assert.equal(only.plan, plan);

    // The window reaches the corner, so the item does not go on either.
    assert.deepEqual(
        moveSelected(
            home,
            [
                { kind: 'opening', id: 'o0' },
                { kind: 'item', id: 'a' },
            ],
            { x: 5000, y: 0 },
        ),
        { openingRefused: 'end' },
    );
    assert.deepEqual(
        moveSelected(home, [...all, { kind: 'item', id: 'a' }], {
            x: 600_000,
            y: 0,
        }),
        { refused: 'outside' },
    );

    const removed = removeSelected(home, [all[0], { kind: 'item', id: 'b' }]);

    assert.equal(removed.plan.walls.length, 3);
    assert.deepEqual(
        removed.items.map(({ id }) => id),
        ['a'],
    );
    assert.equal(removeSelected(home, [all[0]]).items, items);
    assert.equal(removeSelected(home, [{ kind: 'item', id: 'b' }]).plan, plan);
});

await test('a position can be below zero and an angle has a degree sign', () => {
    assert.deepEqual(
        ['1.5', '-0,80', '−250 mm', '0', '-0', '1500', 'left', '', '-'].map(
            parsePosition,
        ),
        [1500, -800, -250, 0, 0, 1500, undefined, undefined, undefined],
    );
    assert.deepEqual(
        ['37', '37°', '-15', '22,5 °', '1e3', '', '45 cm'].map(parseDegrees),
        [37, 37, -15, 22.5, undefined, undefined, undefined],
    );
});

await test('a name follows the longer side and is never upside down', () => {
    const view = { x: 0, y: 0, scale: 0.1 };
    const sofa = itemOf({ width: 1600, depth: 900 });
    const angleOf = (item) => nameInItem(item, 'Sofa', view).angle;

    assert.equal(angleOf(sofa), 0);
    assert.equal(angleOf({ ...sofa, rotation: 37 }), 37);
    assert.equal(angleOf({ ...sofa, rotation: 180 }), 0);
    assert.equal(angleOf({ ...sofa, rotation: 270 }), -90);
    assert.equal(angleOf({ ...sofa, width: 900, depth: 1600 }), -90);
    assert.equal(
        nameInItem({ ...sofa, width: 600 }, 'Three-seat sofa', view).text
            .length <= 13,
        true,
    );
    assert.equal(nameInItem(sofa, 'Sofa', { ...view, scale: 0.01 }), undefined);

    // A lamp above the middle of a table takes the place of its name.
    const lamp = itemOf({ width: 420, depth: 420, mount: 'ceiling' });

    assert.equal(visibleName(sofa, [lamp], 'Sofa', view, NONE), undefined);
    assert.equal(
        visibleName(sofa, [{ ...lamp, x: 700 }], 'Sofa', view, NONE).text,
        'Sofa',
    );
});

await test('the label of a room moves off the furniture', () => {
    const view = { x: 0, y: 0, scale: 0.1 };
    const rooms = roomsOf(ROOM);
    const [usual] = roomLabels(rooms, view);
    const table = itemOf({
        x: usual.at.x * 10,
        y: usual.at.y * 10,
        width: 1600,
        depth: 900,
    });
    const nameOf = () => 'Table';
    const taken = takenByItems([table], nameOf, view);
    const [aside] = roomLabels(rooms, view, taken);
    const { minX, maxX, minY, maxY } = labelBounds(aside);
    const [item] = taken;

    assert.notDeepEqual(aside.at, usual.at);
    assert.ok(
        maxX <= item.minX ||
            minX >= item.maxX ||
            maxY <= item.minY ||
            minY >= item.maxY,
    );
    assert.ok(minX > 0 && maxX < 420 && minY > 0 && maxY < 350);

    // A rug only keeps its own name free, and a full room changes nothing.
    const rug = { ...table, width: 4000, depth: 3300, height: 10 };
    const [onRug] = roomLabels(rooms, view, takenByItems([rug], nameOf, view));

    assert.ok(Math.abs(onRug.at.y - usual.at.y) < 40);
    assert.deepEqual(
        roomLabels(rooms, view, [{ minX: 0, minY: 0, maxX: 999, maxY: 999 }]),
        [usual],
    );
});
