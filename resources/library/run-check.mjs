/** Checks the whole library. Run it with `npm run library:check`. */
import { readFileSync } from 'node:fs';
import { catalogueProblems, floorProblems, problemsOf } from './check.mjs';
import { catalogue, floorMaterials, LICENCES } from './files.mjs';
import { licencesPage } from './licences.mjs';

const problems = catalogueProblems(catalogue);

for (const model of catalogue.models) {
    problems.push(...(await problemsOf(model, catalogue.sources)));
}

for (const material of floorMaterials) {
    problems.push(...floorProblems(material, catalogue.sources));
}

if (
    readFileSync(LICENCES, 'utf8').replaceAll('\r\n', '\n') !==
    licencesPage(catalogue, floorMaterials)
) {
    problems.push(
        'docs/library-licences.md is out of date, run npm run library:build',
    );
}

for (const problem of problems) {
    console.error(problem);
}

console.log(
    problems.length > 0
        ? `Problems in the library: ${problems.length}.`
        : `All ${catalogue.models.length} library models and ${floorMaterials.length} floor materials are in order.`,
);
process.exitCode = problems.length > 0 ? 1 : 0;
