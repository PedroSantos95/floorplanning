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
