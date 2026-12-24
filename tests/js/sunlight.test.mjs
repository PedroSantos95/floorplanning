import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Color, DirectionalLight, Mesh, Vector3 } from 'three';
import { formatDegrees, formatTime } from '../../resources/js/editor/format.ts';
import { DEFAULT_FLOOR_COLOUR } from '../../resources/js/editor/model/paint.ts';
import { roofsOf, roofStepsOf } from '../../resources/js/editor/model/roofs.ts';
import { sunOf } from '../../resources/js/editor/model/sun.ts';
import {
    createDaylight,
    fitShadow,
} from '../../resources/js/editor/view3d/daylight.ts';
import { createFloorLayer } from '../../resources/js/editor/view3d/floorLayer.ts';
import { lightingAt } from '../../resources/js/editor/view3d/lighting.ts';
import { createMaterials } from '../../resources/js/editor/view3d/materials.ts';
import { createOpeningLayer } from '../../resources/js/editor/view3d/openingLayer.ts';
import { sunlight } from './_rays.mjs';
import { COLOURS, planOf, ROOM, withOpenings } from './plans.mjs';

/** Two rooms beside each other and one below both. `w5` divides the first two. */
const THREE = planOf(
    [
        [0, 0],
        [4000, 0],
        [8000, 0],
        [8000, 4000],
        [4000, 4000],
        [0, 4000],
        [0, 8000],
        [8000, 8000],
    ],
    [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
        [4, 5],
        [1, 4],
        [5, 0],
        [5, 6],
        [6, 7],
        [7, 3],
    ],
);

const withHeights = (plan, heights) => ({
    ...plan,
    walls: plan.walls.map((wall) => ({
        ...wall,
        height: heights[wall.id] ?? wall.height,
    })),
});

const SOUTH = { azimuth: 180, altitude: 30 };

/** Every place on a grid inside the walls of `THREE`. */
function placesOf() {
    const places = [];

    for (let x = 100; x < 7950; x += 171) {
        for (let y = 100; y < 7950; y += 171) {
            const isInWall =
                Math.abs(y - 4000) < 60 ||
                (Math.abs(x - 4000) < 60 && y < 4060);

            if (!isInWall) {
                places.push({ x, y });
            }
        }
    }

    return places;
}

await test('the sun comes in through a window on its side only', () => {
    // The lower wall of the room, which runs from x 4200 to 0 at y 3500.
    const reaches = sunlight(
        withOpenings(ROOM, {
            wallId: 'w2',
            offset: 2100,
            width: 2000,
            sill: 900,
            height: 1200,
        }),
    );
    const patch = {
        x: 2100,
        y: 3500 - 1500 / Math.tan(Math.PI / 6),
        height: 1,
    };

    assert.equal(reaches(SOUTH, 0, patch), true);
    // Turned by half a turn the window looks north.
    assert.equal(reaches(SOUTH, 180, patch), false);
    // A high sun does not reach that far.
    assert.equal(reaches({ azimuth: 180, altitude: 75 }, 0, patch), false);
    // Beside the window.
    assert.equal(reaches(SOUTH, 0, { ...patch, x: 500 }), false);
});

await test('the sun comes in through a doorway', () => {
    const reaches = sunlight(
        withOpenings(ROOM, {
            type: 'door',
            wallId: 'w2',
            offset: 2100,
            width: 900,
            height: 2000,
            hinge: 'left',
            swing: 'left',
        }),
    );

    assert.equal(reaches(SOUTH, 0, { x: 2100, y: 2500, height: 1 }), true);
});

await test('no light gets through the roof, whatever the heights', () => {
    for (const heights of [
        {},
        // A counter between two rooms.
        { w5: 1000 },
        // The room below is lower than the two others.
        { w0: 3000, w1: 3000, w2: 3000, w6: 3000 },
        { w0: 3000, w1: 3000, w2: 3000, w6: 3000, w5: 1000 },
        // One room is higher than its neighbours.
        { w0: 3000, w6: 3000 },
    ]) {
        const reaches = sunlight(withHeights(THREE, heights));

        for (const azimuth of [100, 170, 225, 350]) {
            for (const altitude of [4, 35, 80]) {
                for (const place of placesOf()) {
                    for (const height of [1, 2300]) {
                        assert.equal(
                            reaches({ azimuth, altitude }, 0, {
                                ...place,
                                height,
                            }),
                            false,
                            JSON.stringify({
                                heights,
                                azimuth,
                                altitude,
                                place,
                                height,
                            }),
                        );
                    }
                }
            }
        }
    }
});

await test('a roof sinks into the walls and goes up between two heights', () => {
    const [roof] = roofsOf(ROOM);

    // The room is 4200 by 3500 with walls of 100, and the roof 5 wider.
    assert.deepEqual(
        [
            Math.min(...roof.outline.map(({ x }) => x)),
            Math.max(...roof.outline.map(({ x }) => x)),
            Math.min(...roof.outline.map(({ y }) => y)),
            Math.max(...roof.outline.map(({ y }) => y)),
        ].map(Math.round),
        [45, 4155, 45, 3455],
    );
    assert.deepEqual(roofStepsOf(THREE), []);

    const steps = roofStepsOf(withHeights(THREE, { w0: 3000, w6: 3000 }));

    assert.ok(steps.length > 0);
    assert.ok(steps.every(({ bottom, top }) => bottom < 2500 && top === 3000));
});

await test('everything but the glass throws a shadow, and floors show it', () => {
    const materials = createMaterials();
    const openings = createOpeningLayer(materials);
    const floors = createFloorLayer(materials);
    const documents = {
        plan: withOpenings(ROOM, { offset: 2100 }),
        items: [],
        settings: COLOURS,
    };

    openings.update(documents);
    floors.update(documents);

    openings.object.traverse((part) => {
        if (part instanceof Mesh) {
            assert.equal(part.castShadow, part.material !== materials.pane);
        }
    });
    assert.ok(floors.object.children.every((floor) => floor.receiveShadow));
});

await test('the shadow map lies around the home from every side', () => {
    const content = new Box3(new Vector3(-3, 0, 10), new Vector3(9, 2.7, 15));

    for (let azimuth = 0; azimuth < 360; azimuth += 30) {
        for (const altitude of [2, 40, 90]) {
            const sun = new DirectionalLight();
            const [turn, height] = [azimuth, altitude].map(
                (value) => (value * Math.PI) / 180,
            );
            const towards = new Vector3(
                Math.sin(turn) * Math.cos(height),
                Math.sin(height),
                Math.cos(turn) * Math.cos(height),
            );

            fitShadow(sun, towards, content);
            sun.updateMatrixWorld();
            sun.target.updateMatrixWorld();
            sun.shadow.updateMatrices(sun);

            const inside = (point) => {
                const at = point.clone().project(sun.shadow.camera);

                return [at.x, at.y, at.z].every((v) => Math.abs(v) <= 1.0001);
            };

            for (const x of [content.min.x, content.max.x]) {
                for (const z of [content.min.z, content.max.z]) {
                    const top = new Vector3(x, content.max.y, z);

                    assert.ok(inside(top));
                    assert.ok(inside(new Vector3(x, 0, z)));
                    // The end of its shadow on the ground.
                    assert.ok(
                        inside(
                            top.addScaledVector(towards, -top.y / towards.y),
                        ),
                    );
                }
            }

            // No more than a room's height is given away around the home.
            const { left, right } = sun.shadow.camera;

            assert.ok(right - left < 13.5);
        }
    }
});

await test('shadows are drawn again only when something changes', () => {
    const renderer = { shadowMap: {} };
    const daylight = createDaylight(renderer);
    /** Draw one frame. */
    const drawn = () => {
        daylight.prepareShadows();

        const wanted = renderer.shadowMap.needsUpdate === true;

        renderer.shadowMap.needsUpdate = false;

        return wanted;
    };
    const at = (timeMinutes) =>
        daylight.setSun({ ...sunOf(ROOM, '2026-06-21'), timeMinutes });
    const home = new Box3(new Vector3(0, 0, 0), new Vector3(4, 2.5, 3));

    assert.equal(renderer.shadowMap.autoUpdate, false);
    at(720);
    assert.equal(drawn(), false, 'an empty home has no shadow');
    daylight.setContent(home);
    assert.equal(drawn(), true);
    assert.equal(drawn(), false);
    at(800);
    assert.equal(drawn(), true);
    assert.equal(drawn(), false);
    daylight.follow(new DirectionalLight(), 100);
    assert.equal(drawn(), false, 'turning the camera');
    at(0);
    assert.equal(drawn(), false, 'at night');

    at(720);
    drawn();

    const sun = daylight.object.children.find((light) => light.castShadow);
    const strength = sun.intensity;

    daylight.setShadows(false);
    assert.equal(sun.castShadow, false);
    assert.ok(sun.intensity < strength);
    assert.equal(drawn(), false);
    daylight.setShadows(true);
    assert.equal(sun.intensity, strength);
    assert.equal(drawn(), true);
    daylight.dispose();
});

await test('while the sun moves, shadows come every second frame and once more', () => {
    const renderer = { shadowMap: {} };
    const daylight = createDaylight(renderer);
    const home = new Box3(new Vector3(0, 0, 0), new Vector3(4, 2.5, 3));
    const move = (timeMinutes) =>
        daylight.setSun({ ...sunOf(ROOM, '2026-06-21'), timeMinutes });
    /** Whether a frame has new shadows, and whether another has to follow. */
    const frame = () => {
        renderer.shadowMap.needsUpdate = false;

        const waits = daylight.prepareShadows();

        return [renderer.shadowMap.needsUpdate, waits];
    };

    daylight.setContent(home);
    frame();
    frame();

    const drag = [700, 710, 720, 730].map((time) => {
        move(time);

        return frame();
    });

    assert.deepEqual(drag, [
        [true, false],
        [false, true],
        [true, false],
        [false, true],
    ]);
    // The drag ended on an old shadow, and the frame that was asked for has
    // the exact one.
    assert.deepEqual(frame(), [true, false]);
    assert.deepEqual(frame(), [false, false]);

    // A wall that moves never waits.
    for (let at = 0; at < 3; at++) {
        daylight.setContent(home);
        assert.deepEqual(frame(), [true, false]);
    }

    daylight.dispose();
});

await test('the light goes from warm to neutral and is never quite gone', () => {
    const noon = lightingAt(60);
    const evening = lightingAt(3);
    const night = lightingAt(-30);
    const warmth = ({ sun }) => sun.r / sun.b;

    assert.ok(warmth(evening) > 2 * warmth(noon));
    assert.ok(warmth(noon) < 1.3);
    assert.ok(noon.sunStrength > evening.sunStrength);
    assert.equal(night.sunStrength, 0);
    assert.equal(lightingAt(0).sunStrength, 0);
    assert.ok(night.fillStrength > 0);
    assert.ok(night.fillStrength < noon.fillStrength / 3);
    assert.ok(night.sky.b < noon.sky.b / 10);

    // Nothing jumps while the slider moves.
    for (let altitude = -20; altitude < 89; altitude += 0.5) {
        const [a, b] = [altitude, altitude + 0.5].map(lightingAt);

        assert.ok(Math.abs(a.sunStrength - b.sunStrength) < 0.3);
        assert.ok(Math.abs(a.fillStrength - b.fillStrength) < 0.1);
    }
});

await test('a floor stays visible at night, after the tone mapping', () => {
    for (const altitude of [-60, -9, -6, -3, 0]) {
        const { fill, fillStrength } = lightingAt(altitude);
        const lit = new Color(DEFAULT_FLOOR_COLOUR)
            .multiply(fill)
            .multiplyScalar(fillStrength / Math.PI);
        // What NeutralToneMapping does with a dark tone.
        const least = Math.min(lit.r, lit.g, lit.b);
        const taken = least < 0.08 ? least - 6.25 * least ** 2 : 0.04;
        const shown = new Color(lit.r - taken, lit.g - taken, lit.b - taken);
        const [r, g, b] = shown.convertLinearToSRGB().toArray();

        assert.ok(
            Math.min(r, g, b) * 255 > 30,
            `${altitude}: ${[r, g, b].join()}`,
        );
    }
});

await test('times and angles are written out', () => {
    assert.equal(formatTime(0), '00:00');
    assert.equal(formatTime(9 * 60 + 5), '09:05');
    assert.equal(formatTime(1435), '23:55');
    assert.equal(formatDegrees(-33.9), '-33.9°');
});
