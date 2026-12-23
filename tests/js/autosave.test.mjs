import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import {
    combineSaveStates,
    createAutosave,
} from '../../resources/js/editor/store/autosave.ts';

/** An autosave whose server answers when the test says so. */
function setUp() {
    const requests = [];
    const states = [];
    const saved = [];
    const autosave = createAutosave({
        version: 1,
        delay: 100,
        retryDelay: 1000,
        send: (document, version) =>
            new Promise((answer) =>
                requests.push({ document, version, answer }),
            ),
        onState: (state) => states.push(state),
        onSaved: (document, version) => saved.push([document, version]),
    });

    return {
        autosave,
        requests,
        saved,
        states,
        state: () => states.at(-1),
        answer: async (value) => {
            requests.at(-1).answer(value);
            await new Promise((resolve) => setImmediate(resolve));
        },
    };
}

beforeEach(() => {
    mock.timers.reset();
    mock.timers.enable({ apis: ['setTimeout'] });
});

await test('a state is told once, however often the document changes', () => {
    const { autosave, states } = setUp();

    ['a', 'b', 'c'].forEach(autosave.change);
    assert.deepEqual(states, [{ status: 'not_saved', problem: undefined }]);
});

await test('one save is sent after the last of several quick changes', async () => {
    const { autosave, requests, saved, state, answer } = setUp();

    autosave.change('a');
    mock.timers.tick(99);
    autosave.change('b');
    assert.deepEqual(state(), { status: 'not_saved', problem: undefined });
    mock.timers.tick(99);
    assert.equal(requests.length, 0);
    mock.timers.tick(1);

    assert.equal(requests.length, 1);
    assert.equal(requests[0].document, 'b');
    assert.equal(requests[0].version, 1);
    assert.equal(state().status, 'saving');

    await answer({ result: 'saved', version: 2 });
    assert.equal(state().status, 'saved');
    assert.deepEqual(saved, [['b', 2]]);
});

await test('a change during a save waits and starts from the new version', async () => {
    const { autosave, requests, state, answer } = setUp();

    autosave.change('a');
    mock.timers.tick(100);
    autosave.change('b');
    mock.timers.tick(5000);
    assert.equal(requests.length, 1);

    await answer({ result: 'saved', version: 2 });
    assert.equal(state().status, 'not_saved');
    mock.timers.tick(100);

    assert.equal(requests[1].document, 'b');
    assert.equal(requests[1].version, 2);
    await answer({ result: 'saved', version: 3 });
    assert.equal(state().status, 'saved');
});

await test('nothing is sent after a conflict', async () => {
    const { autosave, requests, state, answer } = setUp();

    autosave.change('a');
    mock.timers.tick(100);
    autosave.change('b');
    await answer({ result: 'conflict' });
    autosave.change('c');
    mock.timers.tick(60_000);

    assert.equal(requests.length, 1);
    assert.deepEqual(state(), { status: 'not_saved', problem: 'conflict' });
});

await test('a failed save is sent again with the same version', async () => {
    const { autosave, requests, state, answer } = setUp();

    autosave.change('a');
    mock.timers.tick(100);
    await answer({ result: 'failed' });
    assert.deepEqual(state(), { status: 'not_saved', problem: 'failed' });

    mock.timers.tick(1000);
    assert.equal(requests[1].document, 'a');
    assert.equal(requests[1].version, 1);

    await answer({ result: 'saved', version: 2 });
    assert.deepEqual(state(), { status: 'saved', problem: undefined });
});

await test('a refused save waits for the next change', async () => {
    const { autosave, requests, state, answer } = setUp();

    autosave.change('bad');
    mock.timers.tick(100);
    await answer({ result: 'refused' });
    mock.timers.tick(60_000);
    assert.equal(requests.length, 1);
    assert.deepEqual(state(), { status: 'not_saved', problem: 'refused' });

    autosave.change('good');
    mock.timers.tick(100);
    await answer({ result: 'saved', version: 2 });
    assert.deepEqual(state(), { status: 'saved', problem: undefined });
});

await test('nothing is sent or reported after the page is left', async () => {
    const { autosave, requests, saved, answer } = setUp();

    autosave.change('a');
    mock.timers.tick(100);
    autosave.dispose();
    await answer({ result: 'saved', version: 2 });
    assert.deepEqual(saved, []);

    const second = setUp();
    second.autosave.change('a');
    second.autosave.dispose();
    mock.timers.tick(60_000);
    assert.equal(second.requests.length, 0);
    assert.equal(requests.length, 1);
});

await test('two documents show the state of the least finished one', () => {
    const saved = { status: 'saved' };

    assert.equal(combineSaveStates([saved, saved]).status, 'saved');
    assert.equal(
        combineSaveStates([saved, { status: 'not_saved' }]).status,
        'not_saved',
    );
    assert.equal(
        combineSaveStates([{ status: 'saving' }, { status: 'not_saved' }])
            .status,
        'saving',
    );
    assert.equal(
        combineSaveStates([
            { status: 'not_saved', problem: 'failed' },
            { status: 'not_saved', problem: 'conflict' },
        ]).problem,
        'conflict',
    );
});

await test('flush saves at once and waits for what changes meanwhile', async () => {
    const { autosave, requests, answer } = setUp();
    let result;

    assert.equal(await autosave.flush(), true);
    assert.equal(requests.length, 0);

    autosave.change('a');
    void autosave.flush().then((isSaved) => (result = isSaved));
    assert.equal(requests.length, 1);
    autosave.change('b');
    await answer({ result: 'saved', version: 2 });
    assert.equal(result, undefined);

    mock.timers.tick(0);
    assert.equal(requests[1].document, 'b');
    assert.equal(requests[1].version, 2);
    await answer({ result: 'saved', version: 3 });
    assert.equal(result, true);

    // The usual save does not come on top of it.
    mock.timers.tick(5000);
    assert.equal(requests.length, 2);
});

await test('flush says when it could not save', async () => {
    for (const problem of ['failed', 'refused', 'conflict']) {
        const { autosave, answer } = setUp();

        autosave.change('a');

        const flushed = autosave.flush();

        await answer({ result: problem });
        assert.equal(await flushed, false);
        autosave.dispose();
        assert.equal(await autosave.flush(), false);
    }
});
