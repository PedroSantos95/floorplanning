import { t } from '../lib/i18n.ts';

/** A length as metres and centimetres, such as `4.20 m`. */
export function formatLength(millimetres: number): string {
    return t('editor.metres', { value: (millimetres / 1000).toFixed(2) });
}

/** A time of day in minutes since midnight, such as `18:05`. */
export function formatTime(minutes: number): string {
    return [Math.floor(minutes / 60), minutes % 60]
        .map((part) => String(part).padStart(2, '0'))
        .join(':');
}

/** The day of a stored time, such as `Dec 23, 2026`. */
export function formatDate(time: string): string {
    return new Date(time).toLocaleDateString('en', { dateStyle: 'medium' });
}

/** An angle as whole degrees or with the decimals it has, such as `38.7°`. */
export function formatDegrees(degrees: number): string {
    return t('editor.degrees', { value: degrees });
}

/** Square millimetres as square metres, such as `13.9 m²`. */
export function formatArea(squareMillimetres: number): string {
    return t('editor.square_metres', {
        value: (squareMillimetres / 1_000_000).toFixed(1),
    });
}

/** A length as metres, down to the millimetre when it has any. */
export function formatExactLength(millimetres: number): string {
    return t('editor.metres', {
        value: (millimetres / 1000).toFixed(millimetres % 10 === 0 ? 2 : 3),
    });
}

/**
 * A measured distance: centimetres below one metre and metres with two decimals
 * from there, such as `81.5 cm` and `4.10 m`.
 */
export function formatDistance(millimetres: number): string {
    const whole = Math.round(millimetres);

    return whole < 1000 ? formatCentimetres(whole) : formatLength(whole);
}

/** A length as centimetres, down to the millimetre, such as `81.5 cm`. */
export function formatCentimetres(millimetres: number): string {
    return t('editor.centimetres', { value: millimetres / 10 });
}

/** How tall someone is, such as `165 cm`. */
export const formatHeight = formatCentimetres;

/** A round length without empty decimals, such as `50 cm` or `2 m`. */
export function formatRoundLength(millimetres: number): string {
    return millimetres < 1000
        ? t('editor.centimetres', { value: millimetres / 10 })
        : t('editor.metres', { value: millimetres / 1000 });
}
