/**
 * Writes the model files and `docs/library-licences.md` from
 * `catalogue.json` and `models.mjs`. Run it with `npm run library:build`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import {
    catalogue,
    floorMaterials,
    LICENCES,
    modelFile,
    root,
} from './files.mjs';
import { toGlb } from './glb.mjs';
import { createKit } from './kit.mjs';
import { licencesPage } from './licences.mjs';
import { MODELS } from './models.mjs';

mkdirSync(`${root}public/library`, { recursive: true });

let built = 0;

for (const model of catalogue.models) {
    // A model from somewhere else brings its own file.
    if (model.source !== 'own') {
        continue;
    }

    if (!MODELS[model.id]) {
        throw new Error(`models.mjs has no shape for "${model.id}".`);
    }

    const [shape, colours] = MODELS[model.id];
    const kit = createKit(colours);

    try {
        shape({ w: model.width, d: model.depth, h: model.height }, kit);
        writeFileSync(modelFile(model.id), toGlb(model.id, kit.finish(model)));
    } catch (error) {
        throw new Error(`${model.id}: ${error.message}`, { cause: error });
    }

    built++;
}

writeFileSync(LICENCES, licencesPage(catalogue, floorMaterials));
console.log(`Built ${built} models and docs/library-licences.md.`);
