import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { createHistory } from '../../resources/js/editor/store/history.ts';
import {
    createVariants,
    VARIANT_KEYS,
} from '../../resources/js/editor/store/variants.ts';
import { freeze, itemOf } from './plans.mjs';

const BED = itemOf({ id: 'bed', x: 1000 });
const DESK = itemOf({ id: 'desk', x: 3000 });

const variantOf = (id, name, items = []) =>
    freeze({
        id,
        name,
        items,
        itemsVersion: 1,
        dismissals: [],
        dismissalsVersion: 1,
        owned: [],
        ownedVersion: 1,
    });

const settle = () => new Promise((resolve) => setImmediate(resolve));

/** The store without the plan, with a server that answers when it is told. */
function open(stored = [variantOf(1, 'Main', [BED]), variantOf(2, 'Two')]) {
    const sent = [];
    const request =
        (what) =>
        (...args) =>
            new Promise((answer) => sent.push({ what, args, answer }));
    let page = { variants: stored, openId: stored[0].id };
    let state;
    let opened = 0;

    const variants = createVariants({
        variants: stored,
        openId: stored[0].id,
        library: [],
        requests: Object.fromEntries(
            [
                'saveItems',
                'saveDismissals',
                'saveOwned',
                'add',
                'rename',
                'remove',
                'rememberOpen',
            ].map((what) => [what, request(what)]),
        ),
        rememberVariants: (change) =>
            (page = { ...page, variants: change(page.variants) }),
        rememberOpenId: (openId) => (page = { ...page, openId }),
    });
    const history = createHistory(
        {
            items: variants.items.value,
            dismissals: variants.dismissals.value,
            owned: variants.owned.value,
        },
        (current, next) => {
            state = next;
            variants.receive(current);
        },
        VARIANT_KEYS,
    );

    variants.connect(history, () => opened++);

    return {
        ...variants,
        ...variants.manage,
        history,
        sent,
        page: () => page,
        state: () => state,
        opened: () => opened,
        ids: () => variants.items.value.map(({ id }) => id),
        setItems: (items) => history.run(() => ({ items })),
        /** Answer the oldest open request of a kind. */
        answer: async (what, value) => {
            const index = sent.findIndex((entry) => entry.what === what);

            assert.notEqual(index, -1, `nothing asked for ${what}`);

            const [{ args, answer }] = sent.splice(index, 1);

            answer(value);
            await settle();

            return args;
        },
    };
}

beforeEach(() => {
    mock.timers.reset();
    mock.timers.enable({ apis: ['setTimeout'] });
});

await test('what the user owns belongs to one variant, is saved and can be undone', async () => {
    const home = open();
    const setOwned = (owned) => home.history.run(() => ({ owned }));

    setOwned([7]);
    home.open(2);
    assert.deepEqual(home.owned.value, []);
    assert.deepEqual(
        home.list.value.map(({ owned }) => owned),
        [[7], []],
    );

    // It is saved for the variant it was changed in.
    mock.timers.tick(800);
    await settle();
    assert.deepEqual(
        await home.answer('saveOwned', { result: 'saved', version: 2 }),
        [1, [7], 1],
    );
    assert.deepEqual(home.page().variants[0].owned, [7]);
    assert.equal(home.page().variants[0].ownedVersion, 2);
    assert.equal(
        home.sent.some(({ what }) => what === 'saveItems'),
        false,
    );

    home.open(1);
    home.history.undo();
    assert.deepEqual(home.owned.value, []);
    home.history.redo();
    assert.deepEqual(home.owned.value, [7]);
});

await test('a copy waits until what the user owns is saved', async () => {
    const home = open();

    home.history.run(() => ({ owned: [7] }));
    const copying = home.duplicate();
    await settle();
    assert.equal(
        home.sent.some(({ what }) => what === 'add'),
        false,
    );
    await home.answer('saveOwned', { result: 'saved', version: 2 });
    await home.answer('add', { variant: variantOf(3, 'Main copy') });
    assert.equal(await copying, undefined);
});

await test('each variant keeps its furniture and its steps', () => {
    const home = open();

    home.setItems([BED, DESK]);
    home.open(2);
    assert.equal(home.current.value.name, 'Two');
    assert.deepEqual(home.ids(), []);
    assert.equal(home.state().canUndo, false);
    assert.equal(home.opened(), 1);

    home.setItems([DESK]);
    home.open(1);
    assert.deepEqual(home.ids(), ['bed', 'desk']);
    home.history.undo();
    assert.deepEqual(home.ids(), ['bed']);
    assert.deepEqual(
        home.list.value.map(({ items }) => items.length),
        [1, 1],
    );
});

await test('a save that waits or answers late stays with its own variant', async () => {
    const home = open();

    home.setItems([]);
    home.open(2);
    mock.timers.tick(0);
    assert.deepEqual(await home.answer('rememberOpen'), [2]);
    home.setItems([DESK]);
    mock.timers.tick(800);

    // Both are on their way, each with the version of its own variant.
    assert.deepEqual(
        home.sent.map(({ args }) => args),
        [
            [1, [], 1],
            [2, [DESK], 1],
        ],
    );
    assert.equal(home.saveState.value.status, 'saving');

    await home.answer('saveItems', { result: 'saved', version: 7 });
    assert.equal(home.saveState.value.status, 'saving');
    assert.deepEqual(home.ids(), ['desk']);
    await home.answer('saveItems', { result: 'saved', version: 2 });
    assert.equal(home.saveState.value.status, 'saved');
    assert.deepEqual(
        home
            .page()
            .variants.map(({ items, itemsVersion }) => [
                items.length,
                itemsVersion,
            ]),
        [
            [0, 7],
            [1, 2],
        ],
    );

    // Opening a variant is not a change and saves nothing.
    home.open(1);
    mock.timers.tick(5000);
    assert.deepEqual(
        home.sent.map(({ what }) => what),
        ['rememberOpen'],
    );
    home.setItems([BED]);
    mock.timers.tick(800);
    assert.deepEqual(home.sent.at(-1).args, [1, [BED], 7]);
});

await test('a problem in a variant that is not shown is still reported', async () => {
    const home = open();

    home.setItems([]);
    home.open(2);
    mock.timers.tick(800);
    await home.answer('saveItems', { result: 'conflict' });
    assert.deepEqual(home.saveState.value, {
        status: 'not_saved',
        problem: 'conflict',
    });
});

await test('a copy waits until the changes are saved, and is opened', async () => {
    const home = open();
    const copy = variantOf(3, 'Main copy', [itemOf({ id: 'bed-2' })]);

    home.setItems([BED, DESK]);

    const done = home.duplicate();

    assert.equal(home.isBusy.value, true);
    assert.deepEqual(
        home.sent.map(({ what }) => what),
        ['saveItems'],
    );
    // Another one has to wait, and so does another variant.
    await home.addEmpty();
    home.open(2);
    assert.equal(home.current.value.id, 1);

    await home.answer('saveItems', { result: 'saved', version: 2 });
    assert.deepEqual(await home.answer('add', { variant: copy }), [1]);
    assert.equal(await done, undefined);
    assert.equal(home.isBusy.value, false);
    assert.equal(home.current.value.name, 'Main copy');
    assert.deepEqual(home.ids(), ['bed-2']);
    assert.equal(home.state().canUndo, false);
    assert.equal(home.page().openId, 3);
    assert.equal(home.page().variants.length, 3);
});

await test('nothing is copied when the changes cannot be saved', async () => {
    const home = open();

    home.setItems([]);

    const done = home.duplicate();

    await home.answer('saveItems', { result: 'failed' });
    assert.match(await done, /could not be saved/);
    assert.equal(home.list.value.length, 2);
    assert.equal(
        home.sent.some(({ what }) => what === 'add'),
        false,
    );
});

await test('a variant that is refused leaves everything as it was', async () => {
    const home = open();
    const added = home.addEmpty();

    await home.answer('add', { problem: 'Too many' });
    assert.equal(await added, 'Too many');

    const removed = home.remove(1);

    await home.answer('remove', 'The last one');
    assert.equal(await removed, 'The last one');
    assert.equal(home.current.value.id, 1);
    assert.equal(home.list.value.length, 2);
});

await test('deleting the open variant opens another one and ends its saves', async () => {
    const home = open();

    home.setItems([]);

    const removed = home.remove(1);

    await home.answer('remove');
    assert.equal(await removed, undefined);
    assert.equal(home.current.value.id, 2);
    assert.deepEqual(
        home.page().variants.map(({ id }) => id),
        [2],
    );

    mock.timers.tick(5000);
    assert.deepEqual(
        home.sent.map(({ what, args }) => [what, ...args]),
        [['rememberOpen', 2]],
    );
    assert.equal(home.saveState.value.status, 'saved');
});

await test('a new name shows in the list, and an answer after leaving does nothing', async () => {
    const home = open();
    const renamed = home.rename(1, 'Bed by the window');

    await home.answer('rename');
    await renamed;
    assert.equal(home.current.value.name, 'Bed by the window');
    assert.equal(home.page().variants[0].name, 'Bed by the window');

    const added = home.addEmpty();
    const before = home.page();

    home.dispose();
    await home.answer('add', { variant: variantOf(3, 'Late') });
    assert.equal(await added, undefined);
    assert.equal(home.page(), before);
});

await test('the server hears of the last variant that was opened, one at a time', async () => {
    const home = open([
        variantOf(1, 'One'),
        variantOf(2, 'Two'),
        variantOf(3, 'Three'),
    ]);

    home.open(2);
    mock.timers.tick(0);
    home.open(3);
    home.open(1);
    home.open(3);
    assert.equal(home.sent.length, 1);
    await home.answer('rememberOpen');
    mock.timers.tick(0);
    assert.deepEqual(await home.answer('rememberOpen'), [3]);
    assert.equal(home.sent.length, 0);
});
