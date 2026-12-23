import assert from 'node:assert/strict';
import test from 'node:test';
import { createHistory } from '../../resources/js/editor/store/history.ts';

function setUp() {
    const shown = [];
    const history = createHistory({ plan: 0, items: 0 }, (current, state) =>
        shown.push({ ...current, ...state }),
    );

    return { history, shown, now: () => shown.at(-1) };
}

const setPlan = (plan) => () => ({ plan });

await test('commands are undone and redone one by one', () => {
    const { history, now } = setUp();

    history.run(setPlan(1));
    history.run(({ plan }) => ({ plan: plan + 1, items: 5 }));
    assert.deepEqual(now(), {
        plan: 2,
        items: 5,
        canUndo: true,
        canRedo: false,
    });

    history.undo();
    assert.deepEqual(now(), {
        plan: 1,
        items: 0,
        canUndo: true,
        canRedo: true,
    });
    history.undo();
    assert.deepEqual(now(), {
        plan: 0,
        items: 0,
        canUndo: false,
        canRedo: true,
    });
    assert.equal(history.undo(), false);

    history.redo();
    history.redo();
    assert.deepEqual(now(), {
        plan: 2,
        items: 5,
        canUndo: true,
        canRedo: false,
    });
    assert.equal(history.redo(), false);
});

await test('a new command drops what was undone', () => {
    const { history, now } = setUp();

    history.run(setPlan(1));
    history.undo();
    history.run(setPlan(2));

    assert.equal(history.redo(), false);
    assert.equal(now().plan, 2);
});

await test('a command without a change is not a step', () => {
    const { history, shown } = setUp();

    assert.equal(history.run(setPlan(0)), false);
    assert.equal(shown.length, 0);
});

await test('a drag is one step', () => {
    const { history, now } = setUp();
    const drag = Symbol('drag');

    history.run(setPlan(1));
    history.run(setPlan(2), drag);
    history.run(setPlan(3), drag);
    history.undo();
    assert.equal(now().plan, 1);
    history.redo();
    assert.equal(now().plan, 3);
});

await test('a drag back to its start leaves no step', () => {
    const { history, now } = setUp();
    const drag = Symbol('drag');

    history.run(setPlan(1), drag);
    history.run(setPlan(0), drag);

    assert.deepEqual(now(), {
        plan: 0,
        items: 0,
        canUndo: false,
        canRedo: false,
    });
});

await test('a cancelled drag cannot be redone', () => {
    const { history, now } = setUp();
    const drag = Symbol('drag');

    history.run(setPlan(1));
    history.run(setPlan(2), drag);

    assert.equal(history.cancel(Symbol('other')), false);
    assert.equal(history.cancel(drag), true);
    assert.deepEqual(now(), {
        plan: 1,
        items: 0,
        canUndo: true,
        canRedo: false,
    });
});

await test('a replaced document cannot come back through undo or redo', () => {
    const { history, now } = setUp();

    history.run(setPlan(1));
    history.run(() => ({ items: 5 }));
    history.run(setPlan(2));
    history.run(() => ({ items: 6 }));
    history.undo();
    history.undo();
    history.replace('items', 9);
    assert.deepEqual(now(), {
        plan: 1,
        items: 9,
        canUndo: true,
        canRedo: true,
    });

    // Only the steps of the plan are left.
    history.redo();
    assert.deepEqual(now(), {
        plan: 2,
        items: 9,
        canUndo: true,
        canRedo: false,
    });
    history.undo();
    history.undo();
    assert.deepEqual(now(), {
        plan: 0,
        items: 9,
        canUndo: false,
        canRedo: true,
    });
});

/** Two variants, `items` is what belongs to one of them. */
function setUpVariants() {
    const shown = [];
    const history = createHistory(
        { plan: 0, items: 'a0' },
        (current, state) => shown.push({ ...current, ...state }),
        ['items'],
    );

    return { history, now: () => shown.at(-1) };
}

await test('undo after a switch leaves the furniture of the other variant alone', () => {
    const { history, now } = setUpVariants();

    history.run(() => ({ items: 'a1' }));

    const stepsOfA = history.exchange({ items: 'b0' });

    assert.deepEqual(now(), {
        plan: 0,
        items: 'b0',
        canUndo: false,
        canRedo: false,
    });
    assert.equal(history.undo(), false);

    history.run(() => ({ items: 'b1' }));

    const stepsOfB = history.exchange({ items: 'a1' }, stepsOfA);

    history.undo();
    assert.equal(now().items, 'a0');
    assert.equal(now().canRedo, true);

    // What was undone in one is redone there and nowhere else.
    const undoneOfA = history.exchange({ items: 'b1' }, stepsOfB);

    assert.equal(now().canRedo, false);
    history.undo();
    assert.equal(now().items, 'b0');
    history.exchange({ items: 'a0' }, undoneOfA);
    history.redo();
    assert.equal(now().items, 'a1');
});

await test('wall changes are undone in every variant, the latest step first', () => {
    const { history, now } = setUpVariants();

    history.run(() => ({ items: 'a1' }));
    history.run(setPlan(1));

    const stepsOfA = history.exchange({ items: 'b0' });

    history.run(() => ({ items: 'b1' }));
    history.run(setPlan(2));
    history.undo();
    assert.deepEqual([now().plan, now().items], [1, 'b1']);
    history.undo();
    assert.deepEqual([now().plan, now().items], [1, 'b0']);
    history.undo();
    assert.deepEqual([now().plan, now().items], [0, 'b0']);
    assert.equal(history.undo(), false);

    // Redo goes the same way back.
    history.redo();
    history.redo();
    assert.deepEqual([now().plan, now().items], [1, 'b1']);
    // Undo takes back what was just redone, whenever it was first done.
    history.undo();
    assert.deepEqual([now().plan, now().items], [1, 'b0']);

    history.exchange({ items: 'a1' }, stepsOfA);
    history.undo();
    assert.deepEqual([now().plan, now().items], [0, 'a1']);
    history.undo();
    assert.deepEqual([now().plan, now().items], [0, 'a0']);
});

await test('a step with walls and furniture comes apart after a switch', () => {
    const { history, now } = setUpVariants();
    const both = () => ({ plan: 1, items: 'a1' });

    // In one variant it is one step.
    history.run(both);
    history.undo();
    assert.deepEqual([now().plan, now().items], [0, 'a0']);
    history.redo();
    assert.deepEqual([now().plan, now().items], [1, 'a1']);

    const stepsOfA = history.exchange({ items: 'b0' });

    history.undo();
    assert.deepEqual([now().plan, now().items], [0, 'b0']);

    // The furniture waits for its own variant.
    history.exchange({ items: 'a1' }, stepsOfA);
    history.undo();
    assert.deepEqual([now().plan, now().items], [0, 'a0']);
});

await test('a drag of walls and furniture is one step and can be cancelled', () => {
    const { history, now } = setUpVariants();
    const drag = Symbol('drag');

    history.run(setPlan(1));
    history.run(setPlan(2), drag);
    history.run(() => ({ plan: 3, items: 'a1' }), drag);
    history.run(() => ({ items: 'a2' }), drag);
    history.undo();
    assert.deepEqual([now().plan, now().items], [1, 'a0']);
    history.redo();
    assert.deepEqual([now().plan, now().items], [3, 'a2']);
    history.undo();
    history.run(() => ({ plan: 4, items: 'a3' }), drag);
    assert.equal(history.cancel(drag), true);
    assert.deepEqual(now(), {
        plan: 1,
        items: 'a0',
        canUndo: true,
        canRedo: false,
    });
});
