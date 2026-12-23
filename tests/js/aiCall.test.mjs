import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { followAiCall } from '../../resources/js/lib/aiCall.ts';

const waiting = { id: 7, status: 'waiting', answer: null, message: null };
const running = { ...waiting, status: 'running' };
const done = { ...waiting, status: 'done', answer: { word: 'ready' } };

/** Follows a call whose status is, one after the other, what `looks` says. */
async function follow(start, looks = [], signal = new AbortController()) {
    const calls = { start: 0, look: [] };
    const result = followAiCall({
        start: async () => {
            calls.start += 1;

            return start();
        },
        look: async (id) => {
            calls.look.push(id);
            const next = looks.length > 1 ? looks.shift() : looks[0];

            if (next instanceof Error) {
                throw next;
            }

            return next;
        },
        failed: 'No reply',
        signal: signal.signal,
    }).catch((error) => error.message);

    for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => setImmediate(resolve));
        mock.timers.tick(1000);
    }

    return { calls, result: await result };
}

beforeEach(() => {
    mock.timers.reset();
    mock.timers.enable({ apis: ['setTimeout'] });
});

await test('a stored answer is there at once', async () => {
    const { calls, result } = await follow(() => ({ call: done }));

    assert.deepEqual(result, { word: 'ready' });
    assert.deepEqual(calls, { start: 1, look: [] });
});

await test('a running call is looked at until it is done, also after a lost reply', async () => {
    const { calls, result } = await follow(
        () => ({ call: waiting }),
        [running, new Error('offline'), running, done],
    );

    assert.deepEqual(result, { word: 'ready' });
    assert.deepEqual(calls, { start: 1, look: [7, 7, 7, 7] });
});

await test('a failed call says why and is not started again', async () => {
    const failed = { ...waiting, status: 'failed', message: 'Too long' };
    const { calls, result } = await follow(() => ({ call: waiting }), [failed]);

    assert.equal(result, 'Too long');
    assert.equal(calls.start, 1);
});

await test('a refusal and a lost request end at once', async () => {
    const refused = await follow(() => ({ refused: 'Busy' }));
    assert.equal(refused.result, 'Busy');

    const lost = await follow(() => {
        throw new Error('offline');
    });
    assert.equal(lost.result, 'No reply');
    assert.deepEqual(lost.calls, { start: 1, look: [] });
});

await test('it stops looking when nothing comes back any more', async () => {
    const { calls, result } = await follow(
        () => ({ call: waiting }),
        [new Error('offline')],
    );

    assert.equal(result, 'No reply');
    assert.equal(calls.look.length, 10);
});

await test('nothing is looked at after the page is left', async () => {
    const page = new AbortController();
    page.abort();
    const { calls } = await follow(() => ({ call: waiting }), [done], page);

    assert.deepEqual(calls.look, []);
});
