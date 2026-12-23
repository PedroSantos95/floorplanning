import assert from 'node:assert/strict';
import test from 'node:test';
import {
    metresToMillimetres,
    millimetresToMetres,
} from '../../resources/js/editor/model/units.ts';

await test('one scene unit is one metre', () => {
    assert.equal(millimetresToMetres(4200), 4.2);
    assert.equal(metresToMillimetres(4.2), 4200);
});

await test('lengths read from the scene become whole millimetres', () => {
    assert.equal(metresToMillimetres(1.0004), 1000);
    assert.equal(metresToMillimetres(1.0006), 1001);
    assert.equal(metresToMillimetres(0.1 + 0.2), 300);
});
