import assert from 'node:assert/strict';
import test from 'node:test';
import { t } from '../../resources/js/lib/i18n.ts';
import { passkeyErrorMessage } from '../../resources/js/lib/passkeyError.ts';

await test('t reads the interface copy', () => {
    assert.equal(t('nav.homes'), 'My homes');
});

await test('t fills placeholders once and leaves unknown ones', () => {
    assert.equal(
        t('passkey.default_name', { browser: ':os', os: 'Windows' }),
        ':os on Windows',
    );
    assert.equal(t('passkey.added'), 'Added :time');
});

await test('unexpected passkey errors show plain copy', () => {
    assert.equal(passkeyErrorMessage(null), undefined);
    assert.equal(
        passkeyErrorMessage({
            name: 'UserCancelledError',
            message: 'internal detail',
        }),
        t('passkey.error_cancelled'),
    );
    assert.equal(
        passkeyErrorMessage({
            name: 'PasskeyError',
            message: 'Request failed with status 500',
        }),
        t('passkey.error'),
    );
});

await test('passkey errors from Laravel are kept', () => {
    const message = t('Unable to sign in with this account.');

    assert.equal(
        passkeyErrorMessage({ name: 'PasskeyError', message }),
        message,
    );
});
