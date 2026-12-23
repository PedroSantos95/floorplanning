/**
 * Draws the small pictures of the library panel in headless Chrome. Run it
 * with `npm run library:pictures` after the models have changed.
 *
 * `npm run library:pictures -- --sheet <folder>` draws every model from the
 * front, the side, the back and above instead, with a page to look at them.
 * Set CHROME to the browser when it is not found.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { catalogue, pictureFile, root } from './files.mjs';

const sheetAt = process.argv.indexOf('--sheet');
const sheet = sheetAt > 0 ? resolve(process.argv[sheetAt + 1]) : undefined;
const work = {
    models: catalogue.models.map(({ id }) => id),
    views: sheet ? ['picture', 'front', 'side', 'back', 'above'] : ['picture'],
    size: 256,
};
const TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.glb': 'model/gltf-binary',
};
const chrome = [
    process.env.CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
].find((path) => path && existsSync(path));

if (!chrome) {
    throw new Error('Chrome was not found. Set CHROME to its path.');
}

if (sheet) {
    mkdirSync(sheet, { recursive: true });
}

let drawn = 0;
let browser;

const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;

    if (request.method === 'POST') {
        const chunks = [];

        for await (const chunk of request) {
            chunks.push(chunk);
        }

        const body = Buffer.concat(chunks);
        const [, action, view, id] = path.split('/');

        if (action === 'picture' && work.models.includes(id)) {
            writeFileSync(
                sheet ? join(sheet, `${id}-${view}.webp`) : pictureFile(id),
                body,
            );
            drawn++;
        } else if (action === 'done') {
            finish();
        } else if (action === 'failed') {
            finish(body.toString());
        }

        response.end();
    } else if (path === '/work') {
        response.end(JSON.stringify(work));
    } else {
        const file = join(root, path);

        if (file.startsWith(join(root)) && TYPES[extname(file)]) {
            response.setHeader('Content-Type', TYPES[extname(file)]);
            response.end(existsSync(file) ? readFileSync(file) : undefined);
        } else {
            response.writeHead(404).end();
        }
    }
});

const timer = setTimeout(() => finish('Chrome did not answer.'), 120_000);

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

    if (sheet) {
        writeFileSync(join(sheet, 'index.html'), sheetPage());
    }

    console.log(`Drew ${drawn} pictures${sheet ? ` in ${sheet}` : ''}.`);
}

function sheetPage() {
    const rows = work.models.map(
        (id) =>
            `<tr><th>${id}</th>${work.views.map((view) => `<td><img src="${id}-${view}.webp" alt=""></td>`).join('')}</tr>`,
    );

    return `<!doctype html><meta charset="utf-8"><title>Library sheet</title><table><tr><th></th>${work.views.map((view) => `<th>${view}</th>`).join('')}</tr>${rows.join('')}</table>`;
}

server.listen(0, '127.0.0.1', () => {
    browser = spawn(
        chrome,
        [
            '--headless=new',
            '--no-first-run',
            `--user-data-dir=${join(tmpdir(), `library-pictures-${process.pid}`)}`,
            `http://127.0.0.1:${server.address().port}/resources/library/pictures.html`,
        ],
        { stdio: 'ignore' },
    );
});
