import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../', import.meta.url));

export const catalogue = JSON.parse(
    readFileSync(new URL('catalogue.json', import.meta.url), 'utf8'),
);

export const LICENCES = `${root}docs/library-licences.md`;

/** The browser loads both from `/library`. */
export const modelFile = (id) => `${root}public/library/${id}.glb`;
export const pictureFile = (id) => `${root}public/library/${id}.webp`;
