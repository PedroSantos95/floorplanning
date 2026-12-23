/**
 * The rules every library model has to meet. `npm run library:check` runs them
 * over the whole library. Each function returns a list of problems.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LIBRARY_CATEGORIES } from '../js/editor/model/library.ts';
import { modelFile, pictureFile, root } from './files.mjs';

/** The largest model file and the largest picture, in bytes. */
export const MAX_MODEL_BYTES = 200 * 1024;
export const MAX_PICTURE_BYTES = 20 * 1024;

/** Sizes in the file may differ this much from the catalogue, in metres. */
const TOLERANCE = 0.001;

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

    for (const flag of ['emitsLight', 'tintable', 'keepsProportions']) {
        if (typeof model[flag] !== 'boolean') {
            problems.push(`${flag} is not true or false`);
        }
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

    if (
        !source ||
        ['url', 'author', 'licence'].some((key) => !source[key]?.trim()) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(source.checkedOn ?? '')
    ) {
        problems.push('the source, author, licence or check date is missing');
    } else if (source.commercialUse !== true || source.changes !== true) {
        problems.push('the licence does not allow commercial use and changes');
    }

    return problems;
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
