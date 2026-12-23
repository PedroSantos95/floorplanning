import assert from 'node:assert/strict';
import test from 'node:test';
import {
    imageCorners,
    imageToPlan,
    isOnImage,
    measureOnImage,
    moveImage,
    parseDegrees,
    planToImage,
    rotateImage,
    setImageHidden,
    setImageOpacity,
    setImageScale,
} from '../../resources/js/editor/model/planImage.ts';

/** 1000 by 800 pixels of 10 mm, with its centre on the origin. */
const IMAGE = Object.freeze({
    id: 1,
    url: '/homes/1/image/1',
    width: 1000,
    height: 800,
    placement: Object.freeze({
        x: 0,
        y: 0,
        rotation: 0,
        mmPerPixel: 10,
        opacity: 50,
        hidden: false,
    }),
});

const placed = (changes) => ({
    ...IMAGE,
    placement: { ...IMAGE.placement, ...changes },
});

const near = (actual, expected, tolerance = 1e-6) => {
    assert.ok(
        Math.abs(actual.x - expected.x) <= tolerance &&
            Math.abs(actual.y - expected.y) <= tolerance,
        `${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`,
    );
};

await test('a pixel becomes a place on the plan with scale, position and rotation', () => {
    near(imageToPlan(IMAGE, { x: 0, y: 0 }), { x: -5000, y: -4000 });
    near(imageToPlan(IMAGE, { x: 500, y: 400 }), { x: 0, y: 0 });

    const moved = placed({ x: 700, y: -300, mmPerPixel: 5 });
    near(imageToPlan(moved, { x: 1000, y: 800 }), { x: 3200, y: 1700 });

    // A quarter turn clockwise takes the top left corner to the top right.
    const turned = placed({ rotation: 90 });
    near(imageToPlan(turned, { x: 0, y: 0 }), { x: 4000, y: -5000 });
    near(imageToPlan(turned, { x: 1000, y: 0 }), { x: 4000, y: 5000 });
});

await test('a pixel of a smaller copy is the same place', () => {
    const image = placed({ x: 120, y: 80, rotation: 33, mmPerPixel: 7.3 });

    near(
        imageToPlan(image, { x: 50, y: 20 }, { width: 250, height: 200 }),
        imageToPlan(image, { x: 200, y: 80 }),
    );
});

await test('a place on the plan becomes the pixel it came from', () => {
    const image = placed({ x: -4321, y: 99, rotation: 217.4, mmPerPixel: 3.7 });
    const pixel = { x: 123.4, y: 777 };

    near(planToImage(image, imageToPlan(image, pixel)), pixel);
});

await test('without a scale the longest side is shown as ten metres', () => {
    const image = placed({ mmPerPixel: null });
    const [topLeft, , bottomRight] = imageCorners(image);

    near(topLeft, { x: -5000, y: -4000 });
    near(bottomRight, { x: 5000, y: 4000 });
    assert.equal(
        measureOnImage(image, { x: 0, y: 0 }, { x: 100, y: 0 }),
        undefined,
    );
});

await test('the scale comes from two points and their real distance', () => {
    const [from, to] = [
        { x: 100, y: 100 },
        { x: 400, y: 500 },
    ];
    const scaled = setImageScale(placed({ mmPerPixel: null }), from, to, 4200);

    assert.equal(scaled.placement.mmPerPixel, 8.4);
    assert.ok(Math.abs(measureOnImage(scaled, from, to) - 4200) < 1e-6);
});

await test('the place between the two points stays where it is', () => {
    const before = placed({ x: 1000, y: 2000, rotation: 30 });
    const [from, to] = [
        { x: 0, y: 50 },
        { x: 200, y: 50 },
    ];
    const after = setImageScale(before, from, to, 3000);
    const fixed = { x: 100, y: 50 };

    assert.equal(after.placement.mmPerPixel, 15);
    assert.ok(Number.isInteger(after.placement.x));
    // The centre is rounded to whole millimetres.
    near(imageToPlan(after, fixed), imageToPlan(before, fixed), 0.51);
});

await test('a scale that makes no sense is refused', () => {
    const from = { x: 10, y: 10 };

    assert.equal(
        setImageScale(IMAGE, from, { x: 13, y: 10 }, 1000),
        'too_close',
    );
    assert.equal(
        setImageScale(IMAGE, from, { x: 20, y: 10 }, 20_000),
        'scale_outside',
    );
    assert.equal(
        setImageScale(IMAGE, from, { x: 510, y: 10 }, 1),
        'scale_outside',
    );
});

await test('changes stay within what the server accepts', () => {
    const far = moveImage(IMAGE, { x: 9e9, y: -12.6 }).placement;
    assert.deepEqual([far.x, far.y], [500_000, -13]);

    for (const [degrees, stored] of [
        [360, 0],
        [-1.5, 358.5],
        [359.99, 0],
        [-0.04, 0],
        [725, 5],
        [12.34, 12.3],
    ]) {
        const { rotation } = rotateImage(IMAGE, degrees).placement;

        assert.equal(rotation, stored);
        assert.ok(!Object.is(rotation, -0));
    }

    assert.equal(setImageOpacity(IMAGE, 0).placement.opacity, 10);
    assert.equal(setImageOpacity(IMAGE, 100).placement.opacity, 100);
});

await test('a change that changes nothing gives the same image', () => {
    assert.equal(moveImage(IMAGE, { x: 0.2, y: 0 }), IMAGE);
    assert.equal(rotateImage(IMAGE, 360), IMAGE);
    assert.equal(setImageHidden(IMAGE, false), IMAGE);
    assert.notEqual(setImageHidden(IMAGE, true), IMAGE);
});

await test('a turned image is hit only where it is', () => {
    const turned = placed({ rotation: 90 });

    assert.ok(isOnImage(IMAGE, { x: 4900, y: 0 }));
    assert.ok(!isOnImage(turned, { x: 4900, y: 0 }));
    assert.ok(isOnImage(turned, { x: 0, y: 4900 }));
});

await test('degrees are read with a sign, a comma and a unit', () => {
    assert.equal(parseDegrees('90'), 90);
    assert.equal(parseDegrees(' -1,5° '), -1.5);

    for (const text of ['', 'left', '361', '1.', '9e1', '--1']) {
        assert.equal(parseDegrees(text), undefined, text);
    }
});
