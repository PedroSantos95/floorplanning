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

/** How tall someone is, such as `165 cm`. */
export function formatHeight(millimetres: number): string {
    return t('editor.centimetres', { value: millimetres / 10 });
}

/** A size as in the library, such as `160 × 90 × 82 cm`. */
export function formatSize({
    width,
    depth,
    height,
}: {
    width: number;
    depth: number;
    height: number;
}): string {
    return t('library.size', {
        width: width / 10,
        depth: depth / 10,
        height: height / 10,
    });
}

/** A round length without empty decimals, such as `50 cm` or `2 m`. */
export function formatRoundLength(millimetres: number): string {
    return millimetres < 1000
        ? t('editor.centimetres', { value: millimetres / 10 })
        : t('editor.metres', { value: millimetres / 1000 });
}
