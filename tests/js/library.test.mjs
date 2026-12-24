import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    catalogueProblems,
    entryProblems,
    floorProblems,
    MAX_MODEL_BYTES,
    modelProblems,
    problemsOf,
} from '../../resources/library/check.mjs';
import {
    catalogue,
    floorMaterials,
    modelFile,
} from '../../resources/library/files.mjs';
import { toGlb } from '../../resources/library/glb.mjs';
import { createKit } from '../../resources/library/kit.mjs';
import { licencesPage } from '../../resources/library/licences.mjs';
import { MODELS } from '../../resources/library/models.mjs';
import {
    groupByCategory,
    LIBRARY_CATEGORIES,
    searchLibrary,
} from '../../resources/js/editor/model/library.ts';

const { models, sources } = catalogue;
const find = (id) => models.find((model) => model.id === id);
const read = (id) => readFileSync(modelFile(id));

/** The finished parts of a model, to spoil before they are written. */
function partsOf(id) {
    const model = find(id);
    const kit = createKit();

    MODELS[id][0]({ w: model.width, d: model.depth, h: model.height }, kit);

    return kit.finish(model);
}

function spoiled(id, change) {
    const parts = partsOf(id);

    parts.forEach(({ geometry }) => change(geometry));

    return toGlb(id, parts);
}

await test('every model in the library passes the check', async () => {
    assert.deepEqual(catalogueProblems(catalogue), []);

    for (const model of models) {
        assert.deepEqual(await problemsOf(model, sources), []);
    }
});

await test('a wrong size in the catalogue is found on every axis', async () => {
    const sofa = find('sofa-three-seat');

    for (const axis of ['width', 'depth', 'height']) {
        const problems = await modelProblems(
            { ...sofa, [axis]: sofa[axis] + 20 },
            read(sofa.id),
        );

        assert.equal(problems.length, 1);
        assert.match(problems[0], new RegExp(`^the ${axis} is`));
    }
});

await test('every model with a clear front is found when it is turned', async () => {
    const withFront = models.filter(
        ({ category }) => !/table|lamp|plant|rug|other/.test(category),
    );

    assert.equal(withFront.length, 28);

    for (const model of withFront) {
        const file = spoiled(model.id, (geometry) => geometry.rotateY(Math.PI));

        assert.deepEqual(
            await modelProblems(model, file),
            [
                // Turned around, the chaise is on the other side.
                ...(model.outline === 'rectangle'
                    ? []
                    : ['a part of it is outside its outline']),
                'the front does not face +z',
            ],
            model.id,
        );
    }
});

await test('a model that floats or stands beside its middle is found', async () => {
    const chair = find('chair-wood');
    const floating = spoiled(chair.id, (g) => g.translate(0, 30, 0));
    const aside = spoiled(chair.id, (g) => g.translate(50, 0, 0));

    assert.deepEqual(await modelProblems(chair, floating), [
        'the lowest point is at 30 mm and not on the floor',
    ]);
    assert.deepEqual(await modelProblems(chair, aside), [
        'it is not in the middle along x',
    ]);
});

await test('a file that is broken, missing or too large is found', async () => {
    const box = find('box');
    const file = read(box.id);

    assert.match(
        (await modelProblems(box, file.subarray(0, 100)))[0],
        /does not load/,
    );
    assert.deepEqual(await problemsOf({ ...box, id: 'no-such' }, sources), [
        'no-such: the model file is missing',
        'no-such: the picture is missing',
    ]);
    assert.match(
        (
            await modelProblems(
                box,
                Buffer.concat([file, Buffer.alloc(MAX_MODEL_BYTES)]),
            )
        )[0],
        /bytes$/,
    );
});

await test('the parts to tint and to light have to be there', async () => {
    const plant = { ...find('plant-tall'), tintable: true, emitsLight: true };

    assert.deepEqual(await modelProblems(plant, read(plant.id)), [
        'it can be tinted but has no material "main"',
        'it gives light but has no material "glow"',
    ]);
});

await test('a lamp says where its bulb is, and nothing else does', async () => {
    const lamp = find('ceiling-lamp-pendant');
    const wrong = ['light and emitsLight do not belong together'];

    assert.deepEqual(entryProblems(lamp, sources), []);
    assert.deepEqual(
        entryProblems({ ...lamp, light: undefined }, sources),
        wrong,
    );
    assert.deepEqual(
        entryProblems({ ...lamp, emitsLight: false }, sources),
        wrong,
    );

    for (const change of [{ kind: 'area' }, { at: [0, 92] }, { strength: 0 }]) {
        const light = { ...lamp.light, ...change };

        assert.deepEqual(entryProblems({ ...lamp, light }, sources), wrong);
    }

    const beside = { ...lamp, light: { ...lamp.light, at: [0, 700, 0] } };

    assert.deepEqual(await modelProblems(lamp, read(lamp.id)), []);
    assert.deepEqual(await modelProblems(beside, read(lamp.id)), [
        'its bulb is not inside the material "glow"',
    ]);
});

await test('a model without a licence for commercial use is refused', () => {
    const box = find('box');
    const own = sources.own;

    assert.deepEqual(entryProblems(box, sources), []);

    for (const change of [{ commercialUse: false }, { changes: false }]) {
        assert.deepEqual(entryProblems(box, { own: { ...own, ...change } }), [
            'the licence does not allow commercial use and changes',
        ]);
    }

    for (const change of [{ licence: '' }, { checkedOn: undefined }]) {
        assert.deepEqual(entryProblems(box, { own: { ...own, ...change } }), [
            'the source, author, licence or check date is missing',
        ]);
    }

    assert.equal(entryProblems({ ...box, source: 'other' }, sources).length, 1);
});

await test('every floor passes the check, and a bad one is refused', () => {
    for (const material of floorMaterials) {
        assert.deepEqual(floorProblems(material, sources), []);
    }

    const oak = floorMaterials.find(({ id }) => id === 'oak-parquet');
    const problemsWith = (change, from = sources) =>
        floorProblems({ ...oak, ...change }, from).join('\n');

    assert.match(problemsWith({ id: 'lava' }), /colour picture is missing/);
    assert.match(problemsWith({ id: 'plain' }), /id is not a new one/);
    assert.match(problemsWith({ colour: 'brown' }), /colour is not like/);
    assert.match(problemsWith({ width: 20 }), /width or depth/);
    assert.notEqual(problemsWith({ source: 'nobody' }), '');
    assert.notEqual(
        problemsWith(
            {},
            {
                ...sources,
                [oak.source]: { ...sources[oak.source], commercialUse: false },
            },
        ),
        '',
    );
});

await test('rugs lie under other things and ceiling lamps above them', () => {
    for (const [id, layer] of [
        ['rug-round', 'under'],
        ['ceiling-lamp-flat', 'above'],
        ['table-lamp-desk', 'beside'],
    ]) {
        const model = find(id);

        assert.equal(model.layer, layer);
        assert.deepEqual(entryProblems({ ...model, layer: 'over' }, sources), [
            `the layer is not ${layer}`,
        ]);
    }
});

await test('an outline that does not fit the shape is found', async () => {
    const check = (id, outline) =>
        modelProblems({ ...find(id), outline }, read(id));

    assert.deepEqual(await check('dining-table-round', 'rectangle'), [
        'it is round, and its outline is a rectangle',
    ]);
    assert.deepEqual(await check('desk-simple', 'oval'), [
        'a part of it is outside its outline',
    ]);
    assert.deepEqual(await check('chair-office', 'oval'), [
        'a part of it is outside its outline',
    ]);

    const entry = (outline) =>
        entryProblems({ ...find('sofa-chaise'), outline }, sources);
    const wrong = ['the outline is not a rectangle, an oval or corners'];
    const { outline } = find('sofa-chaise');

    assert.deepEqual(entry(outline), []);
    assert.deepEqual(entry(undefined), wrong);
    assert.deepEqual(entry('round'), wrong);
    // Counterclockwise, outside the box, and not as wide as the box.
    assert.deepEqual(entry(outline.toReversed()), wrong);
    assert.deepEqual(
        entry([
            [0, 0],
            [1.2, 0],
            [1, 1],
        ]),
        wrong,
    );
    assert.deepEqual(
        entry([
            [0, 0],
            [0.9, 0],
            [0.9, 1],
        ]),
        wrong,
    );
});

await test('a default size outside its limits is refused', () => {
    const box = find('box');

    for (const width of [0, 20001, 600.5]) {
        assert.deepEqual(entryProblems({ ...box, width }, sources), [
            'the width and its limits are not whole millimetres in order',
        ]);
    }
});

await test('the licence page names every model', () => {
    const page = licencesPage(catalogue, floorMaterials);

    for (const { id, name } of models) {
        assert.ok(page.includes(`| ${name} `) && page.includes(`\`${id}\``));
    }

    for (const { id, asset } of floorMaterials) {
        assert.ok(page.includes(`\`${id}\``) && page.includes(asset), id);
    }
});

// The panel

const labels = { 'floor-lamp': 'Floor lamps', sofa: 'Sofas' };
const labelOf = (category) => labels[category] ?? category;
const names = (query) =>
    searchLibrary(models, query, labelOf).map(({ name }) => name);

await test('search looks at names and categories', () => {
    assert.deepEqual(names('lamp'), [
        'Floor lamp',
        'Arc floor lamp',
        'Table lamp',
        'Desk lamp',
        'Pendant lamp',
        'Flat ceiling lamp',
        'Three-light ceiling lamp',
    ]);
    assert.deepEqual(names('sofas'), [
        'Two-seat sofa',
        'Three-seat sofa',
        'Sofa with chaise',
    ]);
});

await test('search ignores case, accents, spaces and the order of words', () => {
    assert.deepEqual(names('  SOFÁ two '), ['Two-seat sofa']);
    assert.equal(names('   ').length, models.length);
    assert.deepEqual(names('sofa fridge'), []);
});

await test('models are grouped in the order of the categories', () => {
    const groups = groupByCategory(models);

    assert.deepEqual(
        groups.map(({ category }) => category),
        LIBRARY_CATEGORIES,
    );
    assert.equal(
        groups.reduce((sum, group) => sum + group.models.length, 0),
        models.length,
    );
    assert.deepEqual(groupByCategory([]), []);
});
