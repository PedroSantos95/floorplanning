import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { shallowRef } from 'vue';
import {
    addDetection,
    placeDetection,
    readDetection,
    sentSize,
} from '../../resources/js/editor/model/detection.ts';
import { openingSegment } from '../../resources/js/editor/model/openings.ts';
import { imageToPlan } from '../../resources/js/editor/model/planImage.ts';
import { roomsOf } from '../../resources/js/editor/model/rooms.ts';
import { createDetection } from '../../resources/js/editor/store/detection.ts';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import { t } from '../../resources/js/lib/i18n.ts';
import {
    EMPTY,
    freeze,
    openingProblems,
    planOf,
    ROOM,
    wallsOf,
    withOpenings,
} from './plans.mjs';

const SETTINGS = { wallThickness: 100, wallHeight: 2500 };

/** The recorded answers of the test with five plans, and their image sizes. */
const RECORDED = {
    '01-clean-real-flat': [500, 1040],
    '02-clean-flat': [1400, 1000],
    '03-furnished-dimensions': [1300, 1040],
    '04-scanned-1910s': [880, 1230],
    '05-angled-walls': [1300, 1100],
};

const recorded = (name) =>
    JSON.parse(
        readFileSync(
            new URL(
                `../../docs/tests/plan-recognition/answers/${name}.json`,
                import.meta.url,
            ),
            'utf8',
        ),
    );

/** One pixel is 10 mm, and the top left corner of the image is at 0,0. */
const imageOf = ([width, height], placement = {}) =>
    freeze({
        id: 1,
        url: '',
        width,
        height,
        placement: {
            x: width * 5,
            y: height * 5,
            rotation: 0,
            mmPerPixel: 10,
            opacity: 50,
            hidden: false,
            ...placement,
        },
    });

const SMALL = imageOf([1000, 800]);

const wall = (x1, y1, x2, y2, thickness = 10) => ({
    x1,
    y1,
    x2,
    y2,
    thickness,
});
const opening = (type, index, x, y, width = 80) => ({
    type,
    wall: index,
    x,
    y,
    width,
});

/** 4 by 3 metres with its corner at 1,1. */
const SQUARE = [
    wall(100, 100, 500, 100),
    wall(500, 100, 500, 400),
    wall(500, 400, 100, 400),
    wall(100, 400, 100, 100),
];

const place = (answer, image = SMALL, settings = SETTINGS) => {
    const detection = readDetection(answer, sentSize(image));

    return detection && placeDetection(image, detection, settings);
};

const areas = (plan) =>
    roomsOf(plan)
        .map(({ area }) => Math.round(area / 1e5) / 10)
        .sort((a, b) => a - b);

/** The walls as sorted text, whichever way they run. */
const linesOf = (plan) =>
    wallsOf(plan)
        .map(([a, b, c, d]) => [`${a},${b}`, `${c},${d}`].sort().join(' '))
        .sort();

await test('a clean plan becomes closed rooms with their doors and windows', () => {
    const { plan, counts } = place(
        recorded('02-clean-flat'),
        imageOf(RECORDED['02-clean-flat']),
    );

    assert.deepEqual(counts, { walls: 12, doors: 9, windows: 9 });
    // Living room 4.04 by 4.84, and so on for all nine rooms on the picture.
    assert.deepEqual(areas(plan), [5, 6, 8, 8.7, 9, 9.3, 10.3, 11.5, 19.6]);
    assert.deepEqual(openingProblems(plan), []);

    const [door] = plan.openings.filter(({ type }) => type === 'door');
    const line = openingSegment(plan, door);
    assert.deepEqual([line.start.x, line.end.x], [13000, 13000]);
    assert.deepEqual(
        [line.start.y, line.end.y].sort((a, b) => a - b),
        [4550, 5350],
    );
    assert.deepEqual([door.height, door.sill], [2000, 0]);

    // The front door opens into the hall and not to the outside.
    const wallOfDoor = plan.walls.find(({ id }) => id === door.wallId);
    const start = plan.vertices.find(({ id }) => id === wallOfDoor.start);
    assert.equal(door.swing, start.y < 4950 ? 'right' : 'left');

    const window = plan.openings.find(({ type }) => type === 'window');
    assert.deepEqual([window.width, window.height], [1600, 1200]);
    assert.deepEqual([...new Set(plan.walls.map((one) => one.height))], [2500]);
    assert.deepEqual(
        [...new Set(plan.walls.map((one) => one.thickness))].sort(
            (a, b) => a - b,
        ),
        [120, 200],
    );
});

await test('every recorded plan can be saved, however the image lies', () => {
    for (const [name, size] of Object.entries(RECORDED)) {
        const answer = recorded(name);
        const upright = place(answer, imageOf(size));

        for (const rotation of [0, 1.7, 30, 90, 200.5]) {
            const { plan, counts } = place(answer, imageOf(size, { rotation }));

            assert.deepEqual(counts, upright.counts, `${name} ${rotation}`);
            assert.deepEqual(openingProblems(plan), []);
            assert.equal(roomsOf(plan).length, roomsOf(upright.plan).length);
            assert.ok(
                plan.vertices.every(
                    ({ x, y }) => Number.isInteger(x) && Number.isInteger(y),
                ),
            );
        }
    }
});

await test('the walls lie on the image, also when it is turned and was reduced', () => {
    const image = imageOf([4000, 3200], {
        x: 700,
        y: -300,
        rotation: 30,
        mmPerPixel: 2.5,
    });
    const size = sentSize(image);
    assert.deepEqual(size, { width: 1568, height: 1254 });

    const { plan } = place({ walls: SQUARE, openings: [] }, image);
    const wanted = [
        [100, 100],
        [500, 100],
        [500, 400],
        [100, 400],
    ].map(([x, y]) => imageToPlan(image, { x, y }, size));

    assert.equal(plan.vertices.length, 4);

    for (const corner of wanted) {
        assert.ok(
            plan.vertices.some(
                ({ x, y }) => Math.hypot(x - corner.x, y - corner.y) < 6,
            ),
        );
    }
});

await test('the size as sent is rounded like on the server', () => {
    // The same cases are in PlanDetectionTest.php.
    assert.deepEqual(sentSize({ width: 120, height: 80 }), {
        width: 120,
        height: 80,
    });
    assert.deepEqual(sentSize({ width: 2000, height: 1501 }), {
        width: 1568,
        height: 1177,
    });
});

await test('a wall that stops 30 mm short of another one closes the room', () => {
    const { plan } = place({
        walls: [...SQUARE, wall(300, 103, 300, 397)],
        openings: [],
    });

    assert.deepEqual(areas(plan), [5.5, 5.5]);
    assert.equal(plan.vertices.length, 6);
    assert.ok(linesOf(plan).includes('3000,1000 3000,4000'));
});

await test('a wall that goes a little too far is cut back', () => {
    const { plan } = place({
        walls: [...SQUARE, wall(300, 94, 300, 406)],
        openings: [],
    });

    assert.equal(plan.vertices.length, 6);
    assert.deepEqual(areas(plan), [5.5, 5.5]);
});

await test('slightly slanted walls are straightened and share their corners', () => {
    const { plan } = place({
        walls: [
            wall(100, 100, 500, 104),
            wall(502, 102, 498, 401),
            wall(500, 398, 101, 402),
            wall(98, 400, 102, 99),
            // In line with the wall above, but drawn 2 pixels lower.
            wall(700, 104, 900, 104),
        ],
        openings: [],
    });

    for (const [x1, y1, x2, y2] of wallsOf(plan)) {
        assert.ok(x1 === x2 || y1 === y2);
    }

    assert.equal(roomsOf(plan).length, 1);
    assert.equal(plan.vertices.length, 6);
    // Four corners at the top, now on one line.
    const top = Math.min(...plan.vertices.map(({ y }) => y));
    assert.equal(plan.vertices.filter(({ y }) => y === top).length, 4);
});

await test('a crooked scan is straightened as a whole', () => {
    const radians = (1.5 * Math.PI) / 180;
    const lean = ({ x1, y1, x2, y2, thickness }) => {
        const [sin, cos] = [Math.sin(radians), Math.cos(radians)];
        const at = (x, y) => [x * cos - y * sin, x * sin + y * cos];

        return wall(...at(x1, y1), ...at(x2, y2), thickness);
    };
    const { plan } = place({
        walls: [...SQUARE, wall(300, 100, 300, 400)].map(lean),
        openings: [],
    });

    assert.deepEqual(areas(plan), [5.5, 5.5]);

    for (const [x1, y1, x2, y2] of wallsOf(plan)) {
        assert.ok(x1 === x2 || y1 === y2);
    }
});

await test('an angled wall keeps its angle and its corners', () => {
    const { plan } = place({
        walls: [
            wall(100, 100, 400, 100),
            wall(402, 101, 501, 199),
            wall(500, 200, 500, 400),
            wall(500, 400, 100, 400),
            wall(100, 400, 100, 100),
        ],
        openings: [],
    });

    assert.equal(roomsOf(plan).length, 1);
    assert.ok(linesOf(plan).includes('4000,1000 5000,2000'));
});

await test('doubles, marks and unclear thicknesses are dropped', () => {
    const { plan, counts } = place({
        walls: [
            ...SQUARE,
            wall(102, 101, 498, 101),
            wall(200, 200, 205, 200),
            wall(700, 100, 900, 100, 1),
            wall(700, 300, 900, 300, 90),
        ],
        openings: [],
    });

    assert.equal(plan.walls.length, 6);
    assert.equal(counts.walls, 6);
    assert.deepEqual(
        [...new Set(plan.walls.map(({ thickness }) => thickness))],
        [100],
    );
});

await test('openings stay on their walls, and those that do not fit are dropped', () => {
    const { plan, counts } = place({
        walls: [...SQUARE, wall(700, 100, 750, 100)],
        openings: [
            // Over the corner: pushed inwards.
            opening('door', 0, 130, 100),
            // On top of the first one.
            opening('window', 0, 135, 100),
            // Wider than its wall.
            opening('window', 4, 725, 100, 200),
            // Nowhere near its wall.
            opening('door', 1, 300, 300),
            // Without a wall.
            opening('door', 17, 300, 100),
            opening('window', 2, 300, 401, 120),
        ],
    });

    assert.deepEqual(counts, { walls: 5, doors: 1, windows: 1 });
    assert.deepEqual(openingProblems(plan), []);
});

await test('windows and doors fit under a low ceiling', () => {
    const answer = {
        walls: SQUARE,
        openings: [
            opening('door', 0, 300, 100),
            opening('window', 2, 300, 400),
        ],
    };
    const { plan } = place(answer, SMALL, { ...SETTINGS, wallHeight: 1900 });

    assert.deepEqual(
        plan.openings.map(({ height }) => height),
        [1900, 1000],
    );
    assert.deepEqual(openingProblems(plan), []);
});

await test('an answer that is empty, malformed or outside the image gives nothing', () => {
    const size = { width: 1000, height: 800 };

    for (const answer of [
        undefined,
        null,
        'walls',
        [],
        {},
        { walls: [], openings: [] },
        { walls: SQUARE },
        { walls: 'many', openings: [] },
        { walls: [null], openings: [] },
        { walls: [{ x1: 1, y1: 2 }], openings: [] },
        { walls: [wall('100', 100, 500, 100)], openings: [] },
        { walls: [wall(NaN, 100, 500, 100)], openings: [] },
        { walls: [wall(0, 0, Infinity, 100)], openings: [] },
        { walls: [...SQUARE, wall(100, 100, 1500, 100)], openings: [] },
        { walls: [...SQUARE, wall(-200, 100, 500, 100)], openings: [] },
        { walls: Array(501).fill(SQUARE[0]), openings: [] },
        { walls: SQUARE, openings: Array(501).fill(opening('door', 0, 1, 1)) },
    ]) {
        assert.equal(readDetection(answer, size), undefined);
    }

    const { openings } = readDetection(
        {
            walls: SQUARE,
            openings: [
                null,
                opening('gate', 0, 300, 100),
                opening('door', -1, 300, 100),
                opening('door', 0.5, 300, 100),
                opening('door', '0', 300, 100),
                opening('door', 0, 300, 2000),
                opening('door', 0, 300, 100, -5),
            ],
        },
        size,
    );
    assert.deepEqual(openings, []);
});

await test('walls that are all too short at this scale give nothing', () => {
    const image = imageOf([1000, 800], { mmPerPixel: 0.1 });

    assert.equal(place({ walls: SQUARE, openings: [] }, image), undefined);
});

// Adding it to a plan

const FOUND = place({
    walls: SQUARE,
    openings: [opening('window', 0, 300, 100, 120)],
});

await test('it joins the walls that are there and does not add one twice', () => {
    // A traced room to the left that shares the wall from 1,1 to 1,4, drawn
    // 20 mm beside the one that was found.
    const plan = freeze(
        planOf(
            [
                [-2000, 1000],
                [1020, 1000],
                [1020, 4000],
                [-2000, 4000],
            ],
            [
                [0, 1],
                [1, 2],
                [2, 3],
                [3, 0],
            ],
        ),
    );
    const added = addDetection(plan, FOUND, 'add', SETTINGS).plan;

    assert.equal(added.walls.length, 7);
    assert.equal(roomsOf(added).length, 2);
    assert.deepEqual(added.walls.slice(0, 4), plan.walls);

    // The same once more changes nothing, so it is no step in undo.
    assert.equal(addDetection(added, FOUND, 'add', SETTINGS).plan, added);
});

await test('replacing keeps the sun and the names of rooms that are there again', () => {
    const name = (id, x, y) => ({ id, x, y, name: id });
    const plan = freeze({
        ...withOpenings(ROOM, { type: 'door', offset: 1000 }),
        rooms: [name('Living room', 2000, 1500)],
        sun: { northDeg: 20 },
    });
    const { plan: after } = addDetection(plan, FOUND, 'replace', SETTINGS);

    assert.deepEqual(linesOf(after), linesOf(FOUND.plan));
    assert.deepEqual(
        after.openings.map(({ type }) => type),
        ['window'],
    );
    assert.deepEqual(after.sun, { northDeg: 20 });
    assert.equal(roomsOf(after)[0].details.name, 'Living room');

    // Its place is outside the new rooms.
    const away = { ...plan, rooms: [name('Living room', 500, 500)] };
    assert.deepEqual(
        addDetection(away, FOUND, 'replace', SETTINGS).plan.rooms,
        [],
    );
    assert.equal(
        'rooms' in addDetection(ROOM, FOUND, 'replace', SETTINGS).plan,
        false,
    );
});

await test('a plan that would get too many walls stays as it is', () => {
    const corners = Array.from({ length: 1000 }, (_, index) => [
        20000 + index * 100,
        20000,
    ]);
    const full = planOf(
        corners,
        corners.slice(1).map((_, index) => [index, index + 1]),
    );

    assert.deepEqual(addDetection(full, FOUND, 'add', SETTINGS), {
        refused: 'too_many',
    });
});

// The button and the preview

function setUp({ image = SMALL, plan = EMPTY, answers = [] } = {}) {
    const planImage = shallowRef(image);
    const shownPlan = shallowRef(plan);
    const call = {
        working: shallowRef(false),
        problem: shallowRef(),
        failure: shallowRef(),
    };
    const asked = [];
    const history = createHistory({ plan, planImage: image }, (current) => {
        shownPlan.value = current.plan;
        planImage.value = current.planImage;
    });
    const detection = createDetection({
        store: {
            ...history,
            plan: shownPlan,
            planImage,
            isImageBusy: shallowRef(false),
        },
        settings: SETTINGS,
        call: {
            ...call,
            ask: async (id, again) => {
                asked.push([id, again]);
                call.working.value = true;
                const answer = await answers.shift();
                call.working.value = false;
                call.failure.value = answer?.failure;
                call.problem.value = answer?.problem;

                return answer?.walls ? answer : undefined;
            },
        },
    });
    const lay = (changes) =>
        history.run(({ planImage: current }) => ({
            planImage: {
                ...current,
                placement: { ...current.placement, ...changes },
            },
        }));

    return { detection, history, planImage, shownPlan, asked, call, lay };
}

const ANSWER = {
    walls: SQUARE,
    openings: [opening('door', 1, 500, 250), opening('window', 0, 300, 100)],
};

await test('a preview changes nothing until it is accepted, in one step', async () => {
    const { detection, history, shownPlan, asked } = setUp({
        answers: [ANSWER],
    });

    await detection.detect();
    assert.deepEqual(asked, [[1, false]]);
    assert.deepEqual(detection.preview.value.counts, {
        walls: 4,
        doors: 1,
        windows: 1,
    });
    assert.equal(shownPlan.value, EMPTY);

    assert.equal(detection.accept('add'), undefined);
    assert.equal(shownPlan.value.walls.length, 4);
    assert.equal(shownPlan.value.openings.length, 2);
    assert.equal(detection.preview.value, undefined);
    assert.equal(detection.isAdded.value, true);

    history.undo();
    assert.equal(shownPlan.value, EMPTY);
    assert.equal(history.undo(), false);
    history.redo();
    assert.equal(shownPlan.value.walls.length, 4);
});

await test('replacing walls is undone by one step', async () => {
    const { detection, history, shownPlan } = setUp({
        plan: ROOM,
        answers: [ANSWER],
    });

    await detection.detect();
    detection.accept('replace');
    assert.deepEqual(linesOf(shownPlan.value), linesOf(FOUND.plan));
    history.undo();
    assert.equal(shownPlan.value, ROOM);
});

await test('accepting what is there already says so and keeps the preview', async () => {
    const { detection } = setUp({ answers: [ANSWER, ANSWER] });

    await detection.detect();
    detection.accept('add');
    await detection.detect();
    assert.equal(detection.accept('add'), t('detection.already_there'));
    assert.ok(detection.preview.value);
    detection.discard();
    assert.equal(detection.preview.value, undefined);
});

await test('the preview follows the image and is hidden with it', async () => {
    const { detection, history, lay } = setUp({ answers: [ANSWER] });
    const corner = () =>
        Math.min(...detection.preview.value.plan.vertices.map(({ x }) => x));

    await detection.detect();
    assert.equal(corner(), 1000);
    lay({ x: 5500 });
    assert.equal(corner(), 1500);
    lay({ mmPerPixel: 20 });
    assert.equal(corner(), 5500 - 8000);

    lay({ hidden: true });
    assert.equal(detection.preview.value, undefined);
    assert.equal(detection.accept('add'), undefined);
    assert.equal(detection.disabledReason.value, t('detection.needs_image'));
    history.undo();
    assert.ok(detection.preview.value);

    // Without a scale nobody knows how long the walls are.
    lay({ mmPerPixel: null });
    assert.equal(detection.preview.value, undefined);
    assert.equal(detection.disabledReason.value, t('detection.needs_scale'));
});

await test('another image ends the preview, and a late answer is not shown', async () => {
    let answer;
    const late = new Promise((resolve) => (answer = resolve));
    const { detection, history } = setUp({ answers: [ANSWER, late] });
    const other = { ...SMALL, id: 2 };

    await detection.detect();
    history.replace('planImage', other);
    assert.equal(detection.preview.value, undefined);
    assert.equal(detection.isAnswered.value, false);

    const waiting = detection.detect();
    history.replace('planImage', undefined);
    answer(ANSWER);
    await waiting;
    assert.equal(detection.preview.value, undefined);
    assert.equal(detection.problem.value, undefined);
});

await test('one press at a time, and none without a scale', async () => {
    let answer;
    const late = new Promise((resolve) => (answer = resolve));
    const { detection, asked } = setUp({ answers: [late] });

    const first = detection.detect();
    await detection.detect();
    await detection.detect(true);
    assert.equal(asked.length, 1);
    answer(ANSWER);
    await first;

    const unscaled = setUp({
        image: imageOf([1000, 800], { mmPerPixel: null }),
    });
    await unscaled.detection.detect();
    assert.deepEqual(unscaled.asked, []);
});

await test('an answer without use and a failed call are told apart', async () => {
    const empty = { walls: [], openings: [] };
    const { detection, asked, shownPlan } = setUp({
        answers: [
            empty,
            { failure: 'wrong_shape', problem: 'Wrong' },
            { failure: 'time_limit', problem: 'Too long' },
            ANSWER,
        ],
    });

    for (let turn = 0; turn < 2; turn++) {
        await detection.detect();
        assert.equal(detection.problem.value, t('detection.nothing'));
        assert.equal(detection.isAnswered.value, true);
        assert.equal(detection.preview.value, undefined);
    }

    await detection.detect();
    assert.equal(detection.problem.value, 'Too long');
    assert.equal(detection.isAnswered.value, false);
    assert.equal(shownPlan.value, EMPTY);

    await detection.detect(true);
    assert.equal(detection.problem.value, undefined);
    assert.deepEqual(asked.at(-1), [1, true]);
});
