import assert from 'node:assert/strict';
import test from 'node:test';
import { createViewerHeights } from '../../resources/js/editor/store/viewerHeights.ts';

const DEFAULTS = {
    height: 1700,
    eyeHeights: { standing: null, seated: 1200, child: 1000, wheelchair: 1150 },
};

function memory(value = null) {
    const kept = { value };

    return {
        kept,
        storage: () => ({
            getItem: () => kept.value,
            setItem: (_, next) => (kept.value = next),
        }),
    };
}

await test('the heights of a visitor come back in the same browser', () => {
    const { storage } = memory();
    const heights = createViewerHeights(DEFAULTS, storage);

    assert.equal(heights.eyeHeight.value, 1598);
    assert.equal(heights.setHeight('165'), true);
    assert.equal(heights.eyeHeight.value, 1551);
    heights.preset.value = 'seated';
    assert.equal(heights.setEyeHeight('1.25'), true);
    assert.equal(heights.setEyeHeight('9 m'), false);

    const again = createViewerHeights(DEFAULTS, storage);

    assert.equal(again.eyeHeight.value, 1551);
    again.preset.value = 'seated';
    assert.equal(again.eyeHeight.value, 1250);
});

await test('they work without storage', () => {
    const blocked = createViewerHeights(DEFAULTS, () => {
        throw new Error('SecurityError');
    });
    const full = createViewerHeights(DEFAULTS, () => ({
        getItem: () => null,
        setItem() {
            throw new Error('QuotaExceededError');
        },
    }));

    for (const heights of [blocked, full]) {
        assert.equal(heights.setHeight('180'), true);
        assert.equal(heights.eyeHeight.value, 1692);
    }
});

await test('something else in the storage is ignored', () => {
    const stored = (change) =>
        JSON.stringify({
            ...DEFAULTS,
            eyeHeights: { ...DEFAULTS.eyeHeights, ...change },
        });

    for (const value of [
        'no JSON',
        '7',
        '{}',
        '{"height":1700}',
        '{"height":1700,"eyeHeights":7}',
        stored({ seated: '1200' }),
        stored({ child: 12.5 }),
        stored({ wheelchair: 90000 }),
        stored({ standing: undefined }),
    ]) {
        const { storage } = memory(value);

        assert.deepEqual(
            createViewerHeights(DEFAULTS, storage).settings.value,
            DEFAULTS,
            value,
        );
    }
});
