/**
 * The rules every library model has to meet. `npm run library:check` runs them
 * over the whole library. Each function returns a list of problems.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { signedArea } from '../js/editor/model/geometry.ts';
import { LIBRARY_CATEGORIES } from '../js/editor/model/library.ts';
import { isOnItem, ownOutline } from '../js/editor/model/outline.ts';
import { modelFile, pictureFile, root, textureFile } from './files.mjs';

/** The largest model file and the largest picture, in bytes. */
export const MAX_MODEL_BYTES = 200 * 1024;
export const MAX_PICTURE_BYTES = 20 * 1024;

/** The largest pictures of a floor material, in bytes. */
export const MAX_FLOOR_BYTES = {
    colour: 160 * 1024,
    normal: 100 * 1024,
    roughness: 40 * 1024,
    preview: 5 * 1024,
};

/** Sizes in the file may differ this much from the catalogue, in metres. */
const TOLERANCE = 0.001;

/**
 * How much of the shape may be outside its outline, as a part of the box around
 * it. The tips of some leaves reach out of a round plant.
 */
const OUTSIDE = 0.02;

/** Points along each side of the box at which the shape is compared. */
const GRID = 100;

const AXES = { width: 'x', height: 'y', depth: 'z' };

const itemSize = JSON.parse(
    readFileSync(`${root}resources/js/editor/model/limits.json`, 'utf8'),
).itemSize;

/**
 * How the front shows in the shape. The front of a model is `+z`. Things to
 * sit and lie on are higher at the back. Things that stand against a wall are
 * closed at the back, and have handles, knobs or openings at the front. The
 * other categories look alike from both sides or have no clear sign, so their
 * front has to be checked by eye with `npm run library:pictures -- --sheet`.
 */
const FRONTS = {
    sofa: 'high-back',
    armchair: 'high-back',
    chair: 'high-back',
    bed: 'high-back',
    desk: 'closed-back',
    wardrobe: 'closed-back',
    shelf: 'closed-back',
    'tv-unit': 'closed-back',
    fridge: 'closed-back',
    oven: 'closed-back',
    'washing-machine': 'closed-back',
};

/** Read a model file the way the editor does. */
export async function loadModel(bytes) {
    const { buffer, byteOffset, byteLength } = bytes;
    const { scene } = await new GLTFLoader().parseAsync(
        buffer.slice(byteOffset, byteOffset + byteLength),
        '',
    );

    scene.updateMatrixWorld(true);

    return scene;
}

/** Every triangle of a scene as three points, in metres. */
function trianglesOf(scene) {
    const triangles = [];

    scene.traverse((mesh) => {
        if (!mesh.isMesh) {
            return;
        }

        const { index, attributes } = mesh.geometry;
        const count = index ? index.count : attributes.position.count;
        const point = (i) =>
            new Vector3()
                .fromBufferAttribute(
                    attributes.position,
                    index ? index.getX(i) : i,
                )
                .applyMatrix4(mesh.matrixWorld);

        for (let i = 0; i < count; i += 3) {
            triangles.push([point(i), point(i + 1), point(i + 2)]);
        }
    });

    return triangles;
}

/** Whether the shape faces `+z`, as far as its category can tell. */
function facesForward(scene, box, category) {
    const size = box.getSize(new Vector3());
    let back = 0;
    let front = 0;

    for (const [a, b, c] of trianglesOf(scene)) {
        const normal = b.clone().sub(a).cross(c.clone().sub(a));
        const area = normal.length() / 2;
        const middle = a.clone().add(b).add(c).divideScalar(3);

        if (FRONTS[category] === 'high-back') {
            // Compare what is above two thirds of the height.
            if (middle.y > box.min.y + (size.y * 2) / 3) {
                back += middle.z < (box.min.z + box.max.z) / 2 ? area : 0;
                front += middle.z > (box.min.z + box.max.z) / 2 ? area : 0;
            }
        } else {
            // Compare the flat faces at the very back and at the very front.
            const lies = Math.abs(normal.z) / 2 > area * 0.99;

            back += lies && middle.z < box.min.z + 0.002 ? area : 0;
            front += lies && middle.z > box.max.z - 0.002 ? area : 0;
        }
    }

    return back > front * 2;
}

/** How much of the box is covered by the shape, but not by an outline. */
function outsideOf(triangles, model, outline) {
    const item = {
        ...model,
        libraryModelId: model.id,
        x: 0,
        y: 0,
        rotation: 0,
    };
    const models = new Map([[model.id, { outline }]]);
    const isFree = Array.from({ length: GRID * GRID }, (_, at) => {
        const x = (((at % GRID) + 0.5) / GRID - 0.5) * model.width;
        const y = ((Math.floor(at / GRID) + 0.5) / GRID - 0.5) * model.depth;

        return !isOnItem(item, { x, y }, models);
    });
    const outside = new Set();
    const cells = (values) => [
        Math.max(0, Math.ceil(Math.min(...values) - 0.5)),
        Math.min(GRID - 1, Math.floor(Math.max(...values) - 0.5)),
    ];

    for (const triangle of triangles) {
        // The triangle in cells, seen from above.
        const [a, b, c] = triangle.map(({ x, z }) => ({
            x: ((x * 1000) / model.width + 0.5) * GRID,
            y: ((z * 1000) / model.depth + 0.5) * GRID,
        }));
        const side = (from, to, x, y) =>
            (to.x - from.x) * (y - from.y) - (to.y - from.y) * (x - from.x);
        const turn = Math.sign(side(a, b, c.x, c.y));
        const [left, right] = cells([a.x, b.x, c.x]);
        const [top, bottom] = cells([a.y, b.y, c.y]);

        for (let row = top; turn !== 0 && row <= bottom; row++) {
            for (let column = left; column <= right; column++) {
                const at = row * GRID + column;
                const [x, y] = [column + 0.5, row + 0.5];

                if (
                    isFree[at] &&
                    side(a, b, x, y) * turn >= 0 &&
                    side(b, c, x, y) * turn >= 0 &&
                    side(c, a, x, y) * turn >= 0
                ) {
                    outside.add(at);
                }
            }
        }
    }

    return outside.size / GRID ** 2;
}

/** Whether a list of corners fills the box from side to side, clockwise. */
function isOutline(outline) {
    if (!Array.isArray(outline)) {
        return ['rectangle', 'oval'].includes(outline);
    }

    const isCorner = (corner) =>
        Array.isArray(corner) &&
        corner.length === 2 &&
        corner.every((at) => Number.isFinite(at) && at >= 0 && at <= 1);

    return (
        outline.length >= 3 &&
        outline.every(isCorner) &&
        [0, 1].every((axis) =>
            [0, 1].every((end) => outline.some((at) => at[axis] === end)),
        ) &&
        signedArea(outline.map(([x, y]) => ({ x, y }))) *
            signedArea(ownOutline({ width: 1, depth: 1 }, new Map())) >
            0
    );
}

/** Whether a point in millimetres is in the box around what glows. */
function hasBulbAt(scene, at) {
    const box = new Box3();

    scene.traverse((part) => {
        if (part.material?.name === 'glow') {
            box.expandByObject(part, true);
        }
    });

    return box.containsPoint(new Vector3(...at).divideScalar(1000));
}

/** Whether a model says how it gives light, and only when it does. */
function hasRightLight({ emitsLight, light }) {
    return emitsLight
        ? ['point', 'spot'].includes(light?.kind) &&
              light.at?.length === 3 &&
              light.at.every(Number.isInteger) &&
              light.strength > 0
        : light === undefined;
}

/** What is wrong with the shape in a model file. */
export async function modelProblems(model, bytes) {
    const problems = [];
    let scene;

    if (bytes.length > MAX_MODEL_BYTES) {
        problems.push(`the file has ${bytes.length} bytes`);
    }

    try {
        scene = await loadModel(bytes);
    } catch (error) {
        return [...problems, `the file does not load: ${error.message}`];
    }

    const box = new Box3().setFromObject(scene, true);

    if (box.isEmpty()) {
        return [...problems, 'the file has no shape'];
    }

    const size = box.getSize(new Vector3());

    for (const [name, axis] of Object.entries(AXES)) {
        if (!(Math.abs(size[axis] - model[name] / 1000) <= TOLERANCE)) {
            problems.push(
                `the ${name} is ${Math.round(size[axis] * 1000)} mm in the file and ${model[name]} mm in the catalogue`,
            );
        }
    }

    if (Math.abs(box.min.y) > TOLERANCE) {
        problems.push(
            `the lowest point is at ${Math.round(box.min.y * 1000)} mm and not on the floor`,
        );
    }

    for (const axis of ['x', 'z']) {
        if (Math.abs(box.min[axis] + box.max[axis]) / 2 > TOLERANCE) {
            problems.push(`it is not in the middle along ${axis}`);
        }
    }

    if (isOutline(model.outline)) {
        const triangles = trianglesOf(scene);

        if (outsideOf(triangles, model, model.outline) > OUTSIDE) {
            problems.push('a part of it is outside its outline');
        } else if (
            model.outline === 'rectangle' &&
            outsideOf(triangles, model, 'oval') <= OUTSIDE
        ) {
            problems.push('it is round, and its outline is a rectangle');
        }
    }

    if (FRONTS[model.category] && !facesForward(scene, box, model.category)) {
        problems.push('the front does not face +z');
    }

    const materials = new Set();

    scene.traverse(({ material }) => material && materials.add(material.name));

    if (model.tintable && !materials.has('main')) {
        problems.push('it can be tinted but has no material "main"');
    }

    if (model.emitsLight && !materials.has('glow')) {
        problems.push('it gives light but has no material "glow"');
    } else if (model.light && !hasBulbAt(scene, model.light.at)) {
        problems.push('its bulb is not inside the material "glow"');
    }

    return problems;
}

/** What is wrong with the entry in the catalogue. */
export function entryProblems(model, sources) {
    const problems = [];
    const source = sources[model.source];

    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(model.id ?? '')) {
        problems.push('the id may have only a-z, 0-9 and hyphens');
    }

    if (!model.name?.trim()) {
        problems.push('the name is missing');
    }

    if (!LIBRARY_CATEGORIES.includes(model.category)) {
        problems.push(`the category "${model.category}" is unknown`);
    }

    if (!['floor', 'ceiling'].includes(model.mount)) {
        problems.push('the mount is not floor or ceiling');
    }

    const layer = { rug: 'under', 'ceiling-lamp': 'above' }[model.category];

    if (model.layer !== (layer ?? 'beside')) {
        problems.push(`the layer is not ${layer ?? 'beside'}`);
    }

    if (!isOutline(model.outline)) {
        problems.push('the outline is not a rectangle, an oval or corners');
    }

    for (const flag of ['emitsLight', 'tintable', 'keepsProportions']) {
        if (typeof model[flag] !== 'boolean') {
            problems.push(`${flag} is not true or false`);
        }
    }

    if (!hasRightLight(model)) {
        problems.push('light and emitsLight do not belong together');
    }

    for (const axis of Object.keys(AXES)) {
        const { min, max } = model.limits?.[axis] ?? {};
        const lengths = [itemSize.min, min, model[axis], max, itemSize.max];

        if (
            !lengths.every(Number.isInteger) ||
            lengths.some((length, i) => i > 0 && length < lengths[i - 1])
        ) {
            problems.push(
                `the ${axis} and its limits are not whole millimetres in order`,
            );
        }
    }

    return [...problems, ...sourceProblems(source)];
}

function sourceProblems(source) {
    if (
        !source ||
        ['url', 'author', 'licence'].some((key) => !source[key]?.trim()) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(source.checkedOn ?? '')
    ) {
        return ['the source, author, licence or check date is missing'];
    }

    return source.commercialUse === true && source.changes === true
        ? []
        : ['the licence does not allow commercial use and changes'];
}

/** Every problem of a floor material with its pictures. */
export function floorProblems(material, sources) {
    const { id, asset, colour, width, depth, source } = material;
    const problems = sourceProblems(sources[source]);

    if (!/^[a-z]+(-[a-z]+)*$/.test(id ?? '') || id === 'plain') {
        problems.push('the id is not a new one with only a-z and hyphens');
    }

    if (!/^[A-Za-z0-9]+$/.test(asset ?? '')) {
        problems.push('the name at the source is missing');
    }

    if (!/^#[0-9a-f]{6}$/.test(colour ?? '')) {
        problems.push('the colour is not like #aabbcc');
    }

    // A picture of a floor that is smaller or larger does not look real.
    if (
        ![width, depth].every(
            (length) =>
                Number.isInteger(length) && length >= 300 && length <= 5000,
        )
    ) {
        problems.push('the width or depth is not in whole millimetres');
    }

    for (const [map, most] of Object.entries(MAX_FLOOR_BYTES)) {
        const file = textureFile(id, map);

        if (!existsSync(file)) {
            problems.push(`the ${map} picture is missing`);
        } else if (statSync(file).size > most) {
            problems.push(`the ${map} picture is too large`);
        }
    }

    return problems.map((problem) => `${id}: ${problem}`);
}

/** What is wrong with the catalogue as a whole. */
export function catalogueProblems({ models }) {
    const ids = models.map(({ id }) => id);
    const box = models.find(({ id }) => id === 'box');
    const problems = LIBRARY_CATEGORIES.filter(
        (category) => !models.some((model) => model.category === category),
    ).map((category) => `there is no model in "${category}"`);

    if (new Set(ids).size < ids.length) {
        problems.push('an id is used twice');
    }

    if (models.length < 31) {
        problems.push('there are fewer than 30 models beside the box');
    }

    if (!box || box.keepsProportions) {
        problems.push('there is no box that can get any size');
    }

    return problems;
}

/** Every problem of a model with its files, each starting with its id. */
export async function problemsOf(model, sources) {
    const problems = entryProblems(model, sources);
    const picture = pictureFile(model.id);

    if (existsSync(modelFile(model.id))) {
        problems.push(
            ...(await modelProblems(model, readFileSync(modelFile(model.id)))),
        );
    } else {
        problems.push('the model file is missing');
    }

    if (!existsSync(picture)) {
        problems.push('the picture is missing');
    } else if (statSync(picture).size > MAX_PICTURE_BYTES) {
        problems.push('the picture is too large');
    }

    return problems.map((problem) => `${model.id}: ${problem}`);
}
