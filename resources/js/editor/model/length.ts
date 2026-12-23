/** Whole numbers from here on are millimetres, below it they are metres. */
const FIRST_MILLIMETRES = 100;

const FACTORS = { mm: 1, cm: 10, m: 1000 };

/**
 * Read a length the user typed, in whole millimetres. `4.2`, `4,20`, `4.2m`,
 * `420cm` and `4200` are the same length. Without a unit, a number with a
 * decimal sign or below 100 is in metres and any other is in millimetres.
 */
export function parseLength(text: string): number | undefined {
    return parse(text, (value, hasDecimals) =>
        hasDecimals || value < FIRST_MILLIMETRES ? 'm' : 'mm',
    );
}

/**
 * Read a thickness. Without a unit, a number from 1 to below 100 is in
 * centimetres, a smaller one in metres and a larger one in millimetres.
 */
export function parseThickness(text: string): number | undefined {
    return parse(text, (value) =>
        value < 1 ? 'm' : value < FIRST_MILLIMETRES ? 'cm' : 'mm',
    );
}

/**
 * Read the width or height of a door or window, or how high it sits. Without a
 * unit, a whole number from 10 to below 100 is in centimetres. Any other is
 * read like a length. Zero is a value here.
 */
export function parseOpeningSize(text: string): number | undefined {
    return isZero(text)
        ? 0
        : parse(text, (value, hasDecimals) =>
              hasDecimals || value < 10
                  ? 'm'
                  : value < FIRST_MILLIMETRES
                    ? 'cm'
                    : 'mm',
          );
}

/**
 * Read how tall someone is or how high their eyes are. Without a unit, a number
 * below 10 is in metres, one below 1000 in centimetres and any other in
 * millimetres.
 */
export function parseHeight(text: string): number | undefined {
    return parse(text, (value) =>
        value < 10 ? 'm' : value < 1000 ? 'cm' : 'mm',
    );
}

/** Read a place on the plan: like a length, but it can be zero or below. */
export function parsePosition(text: string): number | undefined {
    const [, sign, size] = /^\s*([-−+]?)(.*)$/s.exec(text)!;

    if (isZero(size)) {
        return 0;
    }

    const length = parseLength(size);

    return length && (sign === '-' || sign === '−' ? -length : length);
}

/** Read an angle in degrees, such as `37`, `-15` or `22,5°`. */
export function parseDegrees(text: string): number | undefined {
    const [, sign, digits] =
        /^\s*([-−+]?)\s*(\d+[.,]?\d*|[.,]\d+)\s*°?\s*$/.exec(text) ?? [];

    if (!digits) {
        return undefined;
    }

    const degrees = Number(digits.replace(',', '.'));

    return sign === '-' || sign === '−' ? -degrees : degrees;
}

function isZero(text: string): boolean {
    return /^\s*0+([.,]0*)?\s*(mm|cm|m)?\s*$/i.test(text);
}

/** Read the size of a product or an item. Without a unit it is in centimetres. */
export function parseCentimetres(text: string): number | undefined {
    return parse(text, () => 'cm');
}

function parse(
    text: string,
    guess: (value: number, hasDecimals: boolean) => keyof typeof FACTORS,
): number | undefined {
    const [, digits, unit] =
        /^\s*(\d+[.,]?\d*|[.,]\d+)\s*(mm|cm|m)?\s*$/i.exec(text) ?? [];

    if (!digits) {
        return undefined;
    }

    const value = Number(digits.replace(',', '.'));
    const factor =
        FACTORS[
            (unit?.toLowerCase() ??
                guess(value, /[.,]/.test(digits))) as keyof typeof FACTORS
        ];

    return Math.round(value * factor) || undefined;
}
