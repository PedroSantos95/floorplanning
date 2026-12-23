import { t } from '../lib/i18n.ts';

/** A length as metres and centimetres, such as `4.20 m`. */
export function formatLength(millimetres: number): string {
    return t('editor.metres', { value: (millimetres / 1000).toFixed(2) });
}

/** A length as metres, down to the millimetre when it has any. */
export function formatExactLength(millimetres: number): string {
    return t('editor.metres', {
        value: (millimetres / 1000).toFixed(millimetres % 10 === 0 ? 2 : 3),
    });
}

/** A round length without empty decimals, such as `50 cm` or `2 m`. */
export function formatRoundLength(millimetres: number): string {
    return millimetres < 1000
        ? t('editor.centimetres', { value: millimetres / 10 })
        : t('editor.metres', { value: millimetres / 1000 });
}
