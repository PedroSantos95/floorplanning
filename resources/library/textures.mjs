/**
 * Makes the small pictures of the floor materials in `public/materials` from
 * downloaded ones, and writes the average colour of each to
 * `floorMaterials.json`. Run it with `npm run library:textures -- <folder>`.
 *
 * The folder holds the files of ambientCG as they come out of the ZIP files,
 * such as `WoodFloor040_1K-JPG_Color.jpg`. Set CHROME to the browser when it is
 * not found.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { findChrome } from './chrome.mjs';
import {
    FLOOR_MATERIALS,
    floorMaterials,
    root,
    textureFile,
} from './files.mjs';

const folder = process.argv[2] && resolve(process.argv[2]);

if (!folder) {
    throw new Error('Give the folder with the downloaded pictures.');
}

const MAPS = {
    colour: { file: 'Color', side: 1024, quality: 0.78 },
    normal: { file: 'NormalGL', side: 512, quality: 0.8 },
    roughness: { file: 'Roughness', side: 512, quality: 0.6 },
};

/** The previews show a piece of the floor of this size, in millimetres. */
const PREVIEW = { side: 112, reach: 1000 };

mkdirSync(`${root}public/materials`, { recursive: true });

/** Runs in the browser. */
async function convert({ materials, maps, preview }) {
    const send = (path, body) => fetch(path, { method: 'POST', body });
    const toWebp = (canvas, quality) =>
        new Promise((done) => canvas.toBlob(done, 'image/webp', quality));
    const draw = (image, from, width, height) => {
        const canvas = Object.assign(document.createElement('canvas'), {
            width,
            height,
        });
        const context = canvas.getContext('2d', { willReadFrequently: true });

        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, ...from, 0, 0, width, height);

        return canvas;
    };

    for (const { id, width, depth } of materials) {
        for (const [map, { side, quality }] of Object.entries(maps)) {
            const image = new Image();

            image.src = `/${id}/${map}`;
            await image.decode();

            const { naturalWidth: w, naturalHeight: h } = image;
            const scale = Math.min(1, side / Math.max(w, h));
            const canvas = draw(image, [w, h], w * scale, h * scale);

            await send(`/${id}/${map}`, await toWebp(canvas, quality));

            if (map === 'colour') {
                const { data } = canvas
                    .getContext('2d')
                    .getImageData(0, 0, canvas.width, canvas.height);
                const sum = [0, 0, 0];

                data.forEach(
                    (value, at) => at % 4 < 3 && (sum[at % 4] += value),
                );

                const colour = sum
                    .map((all) => Math.round((all * 4) / data.length))
                    .map((value) => value.toString(16).padStart(2, '0'))
                    .join('');
                const reach = Math.min(preview.reach, width, depth);
                const small = draw(
                    image,
                    [(w * reach) / width, (h * reach) / depth],
                    preview.side,
                    preview.side,
                );

                await send(`/${id}/average`, `#${colour}`);
                await send(`/${id}/preview`, await toWebp(small, 0.8));
            }
        }
    }

    await send('/done');
}

const page = `<!doctype html><script type="module">
(${convert.toString()})(${JSON.stringify({ materials: floorMaterials, maps: MAPS, preview: PREVIEW })})
    .catch((error) => fetch('/failed', { method: 'POST', body: String(error) }));
</script>`;

const colours = new Map();
let bytes = 0;
let browser;

const server = createServer(async (request, response) => {
    const [, id, what] = request.url.split('/');
    const material = floorMaterials.find((one) => one.id === id);

    if (request.method === 'POST') {
        const chunks = [];

        for await (const chunk of request) {
            chunks.push(chunk);
        }

        const body = Buffer.concat(chunks);

        if (material && what === 'average') {
            colours.set(id, body.toString());
        } else if (material) {
            writeFileSync(textureFile(id, what), body);
            bytes += body.length;
        }

        response.end();

        if (id === 'done') {
            finish();
        } else if (id === 'failed') {
            finish(body.toString());
        }
    } else if (material && MAPS[what]) {
        const name = `${material.asset}_1K-JPG_${MAPS[what].file}.jpg`;

        response.end(readFileSync(join(folder, name)));
    } else {
        response.setHeader('Content-Type', 'text/html');
        response.end(page);
    }
});

const timer = setTimeout(() => finish('Chrome did not answer.'), 60_000);

function finish(problem) {
    clearTimeout(timer);
    browser?.kill();
    server.close();
    server.closeAllConnections();

    if (problem) {
        console.error(problem);
        process.exitCode = 1;

        return;
    }

    writeFileSync(
        FLOOR_MATERIALS,
        `${JSON.stringify(
            floorMaterials.map((one) => ({
                ...one,
                colour: colours.get(one.id),
            })),
            null,
            4,
        )}\n`,
    );
    console.log(
        `Made ${floorMaterials.length} floor materials, ${Math.round(bytes / 1024)} kB. Now run npm run library:build.`,
    );
}

server.listen(0, '127.0.0.1', () => {
    browser = spawn(
        findChrome(),
        [
            '--headless=new',
            '--no-first-run',
            `--user-data-dir=${join(tmpdir(), `library-textures-${process.pid}`)}`,
            `http://127.0.0.1:${server.address().port}/`,
        ],
        { stdio: 'ignore' },
    );
});
