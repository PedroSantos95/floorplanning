import assert from 'node:assert/strict';
import test from 'node:test';
import { placeLabel } from '../../resources/js/editor/view2d/placeLabel.ts';
import {
    formatLength,
    formatRoundLength,
} from '../../resources/js/editor/format.ts';
import {
    clipSegment,
    segmentCrossing,
} from '../../resources/js/editor/model/geometry.ts';
import {
    parseLength,
    parseOpeningSize,
} from '../../resources/js/editor/model/length.ts';
import {
    fitView,
    gridStep,
    isInView,
    scaleBarLength,
    toPlan,
    toScreen,
    zoomAt,
} from '../../resources/js/editor/model/viewport.ts';

await test('a plan is in view only when all of it is on the screen', () => {
    const bounds = { minX: 0, minY: 0, maxX: 8000, maxY: 4000 };
    const size = { width: 1000, height: 600 };
    const view = fitView(bounds, size);

    assert.ok(isInView(bounds, view, size));
    assert.ok(isInView(undefined, view, size));
    assert.ok(!isInView(bounds, view, { ...size, width: 500 }));
    assert.ok(!isInView(bounds, { ...view, x: -1 }, size));
});

await test('a length moves away from a door', () => {
    const line = {
        start: { x: 100, y: 200 },
        end: { x: 500, y: 200 },
        width: 50,
        offset: 5,
    };
    const door = { minX: 260, minY: 120, maxX: 340, maxY: 195 };
    const everywhere = { ...door, minX: 0, maxX: 600 };

    assert.deepEqual(placeLabel(line), { x: 300, y: 182 });
    // Below the line when that is the outside.
    assert.deepEqual(placeLabel({ ...line, away: { x: 300, y: 0 } }), {
        x: 300,
        y: 218,
    });
    assert.deepEqual(placeLabel({ ...line, avoid: [door] }), {
        x: 180,
        y: 182,
    });
    assert.deepEqual(placeLabel({ ...line, avoid: [everywhere] }), {
        x: 300,
        y: 218,
    });
    assert.deepEqual(
        placeLabel({ ...line, avoid: [{ ...everywhere, maxY: 400 }] }),
        { x: 300, y: 182 },
    );
});

await test('typed lengths are read as metres or millimetres', () => {
    for (const text of ['4.2', '4,20', '4.2m', '420cm', '4200', '4200 mm']) {
        assert.equal(parseLength(text), 4200, text);
    }

    assert.equal(parseLength('4'), 4000);
    assert.equal(parseLength('4.'), 4000);
    assert.equal(parseLength(',5'), 500);
    assert.equal(parseLength('100'), 100);
});

await test('anything else is not a length', () => {
    for (const text of ['', '.', '0', '4.2.1', '4c', '-3', 'm', '1e3']) {
        assert.equal(parseLength(text), undefined, text);
    }
});

await test('the size of a door or window can be typed in centimetres', () => {
    for (const text of ['0.8', '0,80', '80', '80cm', '800', '800 mm']) {
        assert.equal(parseOpeningSize(text), 800, text);
    }

    assert.equal(parseOpeningSize('1.2'), 1200);
    assert.equal(parseOpeningSize('1'), 1000);

    for (const text of ['0', '0.00', '0 cm']) {
        assert.equal(parseOpeningSize(text), 0, text);
    }

    for (const text of ['', 'm', '-1', '1x']) {
        assert.equal(parseOpeningSize(text), undefined, text);
    }
});

await test('lengths are shown in metres and centimetres', () => {
    assert.equal(formatLength(4200), '4.20 m');
    assert.equal(formatLength(80), '0.08 m');
    assert.equal(formatRoundLength(50), '5 cm');
    assert.equal(formatRoundLength(2000), '2 m');
});

await test('zooming keeps what is under the pointer', () => {
    const view = { x: 30, y: -70, scale: 0.1 };
    const pointer = { x: 400, y: 300 };
    const zoomed = zoomAt(view, pointer, 1.7);
    const before = toPlan(view, pointer);
    const after = toPlan(zoomed, pointer);

    assert.ok(Math.abs(before.x - after.x) < 1e-6);
    assert.ok(Math.abs(before.y - after.y) < 1e-6);
    assert.equal(zoomAt(view, pointer, 1e9).scale, 2);
});

await test('fitting shows every corner of the plan', () => {
    const size = { width: 1000, height: 600 };

    for (const reach of [100, 4200, 60_000, 500_000]) {
        const bounds = { minX: -reach, minY: 0, maxX: reach, maxY: reach };
        const view = fitView(bounds, size);
        const first = toScreen(view, { x: -reach, y: 0 });
        const last = toScreen(view, { x: reach, y: reach });

        assert.ok(first.x >= 0 && first.y >= 0);
        assert.ok(last.x <= size.width && last.y <= size.height);
    }

    assert.equal(fitView(undefined, size).x, 500);
});

await test('grid and scale bar stay readable at any zoom', () => {
    for (let scale = 0.002; scale <= 2; scale *= 1.1) {
        assert.ok(gridStep(scale) * scale >= 8);

        const pixels = scaleBarLength(scale, 140) * scale;
        assert.ok(pixels > 50 && pixels <= 140.001, `${scale}: ${pixels}`);
    }
});

await test('segments are clipped and crossed', () => {
    const line = { start: { x: -100, y: 50 }, end: { x: 300, y: 50 } };
    const box = { minX: 0, minY: 0, maxX: 100, maxY: 100 };

    assert.deepEqual(clipSegment(line, box), {
        start: { x: 0, y: 50 },
        end: { x: 100, y: 50 },
    });
    assert.equal(clipSegment(line, { ...box, minY: 60 }), undefined);

    const upright = { start: { x: 10, y: 0 }, end: { x: 10, y: 100 } };
    assert.deepEqual(segmentCrossing(line, upright), { x: 10, y: 50 });
    assert.equal(
        segmentCrossing(line, { ...upright, end: { x: 10, y: 40 } }),
        undefined,
    );
    assert.equal(segmentCrossing(line, line), undefined);
});
