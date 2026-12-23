import assert from 'node:assert/strict';
import test from 'node:test';
import {
    CITIES,
    cityOf,
    dateOf,
    hasSameShape,
    isSunDate,
    parseLatitude,
    placeAt,
    positionAt,
    setSun,
    sunDirection,
    sunOf,
    sunPosition,
    wholeTurn,
} from '../../resources/js/editor/model/sun.ts';
import { ROOM } from './plans.mjs';

const near = (actual, expected, by, about) =>
    assert.ok(
        Math.abs(actual - expected) <= by,
        `${about ?? ''} ${actual} is not ${expected}`,
    );

const at = (id, date, time) => {
    const { latitude, longitude } = CITIES.find((city) => city.id === id);
    const [hours, minutes] = time.split(':').map(Number);

    return sunPosition({
        northDeg: 0,
        latitude,
        longitude,
        date,
        timeMinutes: hours * 60 + minutes,
    });
};

await test('the position matches the example published by NREL', () => {
    // Solar Position Algorithm, table A5.1: 17 October 2003, 12:30:30 at
    // UTC-7. Zenith 50.11162, azimuth 194.34024, with 0.014 of refraction.
    const { altitude, azimuth } = positionAt(
        Date.UTC(2003, 9, 17, 19, 30, 30),
        39.742476,
        -105.1786,
    );

    near(altitude, 90 - 50.11162, 0.03);
    near(azimuth, 194.34024, 0.03);
});

await test('sunrise and sunset match the published times', () => {
    // The upper edge of the sun is on the horizon at -0.833 degrees. In these
    // places the sun moves about 0.1 to 0.2 degrees in a minute.
    for (const [id, date, sunrise, sunset] of [
        ['lisbon', '2025-06-21', '06:12', '21:05'],
        ['lisbon', '2025-12-21', '07:51', '17:19'],
        ['london', '2024-06-21', '04:43', '21:21'],
        ['new_york', '2024-06-21', '05:25', '20:31'],
        ['sydney', '2024-12-21', '05:41', '20:05'],
    ]) {
        const rises = at(id, date, sunrise);
        const sets = at(id, date, sunset);

        near(rises.altitude, -0.833, 0.35, `${id} ${sunrise}`);
        near(sets.altitude, -0.833, 0.35, `${id} ${sunset}`);
        assert.ok(rises.azimuth < 180 && sets.azimuth > 180);
    }
});

await test('the sun is low in December and does not set in the far north', () => {
    const highest = (id, date) =>
        Math.max(
            ...Array.from(
                { length: 24 * 12 },
                (_, step) =>
                    at(id, date, `${Math.floor(step / 12)}:${(step % 12) * 5}`)
                        .altitude,
            ),
        );

    // 90 - latitude, with the tilt of the earth added or taken away.
    near(highest('lisbon', '2026-06-21'), 90 - 38.7223 + 23.44, 0.05);
    near(highest('lisbon', '2026-12-21'), 90 - 38.7223 - 23.44, 0.05);
    assert.ok(highest('tromso', '2026-12-21') < 0);
    assert.ok(at('tromso', '2026-06-21', '0:00').altitude > 0);
    // In the south it stands in the north at midday.
    near(
        Math.cos((at('sydney', '2026-06-21', '12:0').azimuth * Math.PI) / 180),
        1,
        0.02,
    );
});

await test('north turns the direction clockwise on the plan', () => {
    const east = { altitude: 0, azimuth: 90 };
    const is = (direction, x, y, up) => {
        near(direction.x, x, 1e-9);
        near(direction.y, y, 1e-9);
        near(direction.up, up, 1e-9);
    };

    is(sunDirection(east, 0), 1, 0, 0);
    is(sunDirection(east, 90), 0, 1, 0);
    is(sunDirection(east, 180), -1, 0, 0);
    // From the south, at the bottom of the plan.
    is(
        sunDirection({ altitude: 30, azimuth: 180 }, 0),
        0,
        Math.sqrt(3) / 2,
        0.5,
    );
});

await test('a home without settings shows Lisbon at noon today', () => {
    const sun = sunOf(ROOM, '2026-03-04');

    assert.equal(cityOf(sun).id, 'lisbon');
    assert.equal(sun.date, '2026-03-04');
    assert.equal(sun.timeMinutes, 720);
    assert.equal(sun.northDeg, 0);
    assert.equal(sunOf(ROOM).date, dateOf(new Date()));
    assert.equal(dateOf(new Date(2026, 0, 9, 23, 59)), '2026-01-09');
});

await test('only what was set is kept, and the plan is never changed', () => {
    const turned = setSun(ROOM, { northDeg: 90 });
    const dated = setSun(turned, { date: '2026-06-21' });

    assert.equal('sun' in ROOM, false);
    assert.deepEqual(turned.sun, { northDeg: 90 });
    assert.deepEqual(dated.sun, { northDeg: 90, date: '2026-06-21' });
    assert.equal(dated.walls, ROOM.walls);

    // Nothing changes, so there is nothing to undo.
    assert.equal(setSun(dated, { northDeg: 90 }), dated);
    assert.equal(setSun(ROOM, { date: undefined }), ROOM);

    // Back to today.
    assert.deepEqual(setSun(dated, { date: undefined }).sun, { northDeg: 90 });
    assert.equal('sun' in setSun(turned, { northDeg: undefined }), false);
});

await test('moving the sun leaves the shape of the plan alone', () => {
    assert.ok(hasSameShape(ROOM, setSun(ROOM, { northDeg: 90 })));
    assert.equal(
        hasSameShape(ROOM, { ...ROOM, walls: [...ROOM.walls] }),
        false,
    );
    assert.equal(hasSameShape(ROOM, { ...ROOM, rooms: [] }), false);
    assert.equal(hasSameShape({ ...ROOM, rooms: [] }, ROOM), false);
});

await test('a latitude alone has a clock that follows the sun', () => {
    const position = sunPosition({
        ...sunOf(ROOM, '2026-03-20'),
        ...placeAt(-45),
    });

    assert.equal(cityOf(placeAt(-45)), undefined);
    near(position.altitude, 45, 0.5);
    near(Math.cos((position.azimuth * Math.PI) / 180), 1, 0.01);
});

await test('a latitude can be typed in several ways', () => {
    for (const [text, latitude] of [
        ['38.7', 38.7],
        [' 38,7° ', 38.7],
        ['-33.9', -33.9],
        ['33.9 S', -33.9],
        ['70 n', 70],
        ['0', 0],
        ['-0', 0],
        ['90', 90],
        ['90.1', undefined],
        ['-91', undefined],
        ['-5 S', undefined],
        ['north', undefined],
        ['', undefined],
    ]) {
        assert.equal(parseLatitude(text), latitude, text);
    }
});

await test('only real days of the allowed years are dates', () => {
    assert.ok(isSunDate('2028-02-29'));
    assert.ok(isSunDate('1900-01-01') && isSunDate('2100-12-31'));

    for (const text of [
        '',
        '2026-02-29',
        '2026-13-01',
        '1899-12-31',
        '2101-01-01',
        '0002-01-01',
        '2026-6-1',
    ]) {
        assert.equal(isSunDate(text), false, text);
    }
});

await test('a turn stays from 0 up to 360', () => {
    assert.deepEqual(
        [0, 359.4, 359.6, -1, 725, -360].map(wholeTurn),
        [0, 359, 0, 359, 5, 0],
    );
});
