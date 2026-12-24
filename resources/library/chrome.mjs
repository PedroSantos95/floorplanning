import { existsSync } from 'node:fs';

/** The browser that draws pictures. Set CHROME when it is not found. */
export function findChrome() {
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

    return chrome;
}
