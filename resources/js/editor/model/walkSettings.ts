import { parseHeight } from './length.ts';
import type { Range } from './library.ts';
import limits from './limits.json' with { type: 'json' };

export const EYE_HEIGHT_PRESETS = [
    'standing',
    'seated',
    'child',
    'wheelchair',
] as const;

export type EyeHeightPreset = (typeof EYE_HEIGHT_PRESETS)[number];

/**
 * How tall the user is and from which height each preset looks, in whole
 * millimetres. They belong to the user and not to a home. The server checks
 * them in `WalkSettingsRequest.php` and holds the defaults in `User.php`.
 */
export type WalkSettings = {
    height: number;
    eyeHeights: Record<Exclude<EyeHeightPreset, 'standing'>, number> & {
        /** Follows from the height when it is empty. */
        standing: number | null;
    };
};

/** Eyes are a little below the top of the head. */
const EYES_AT = 0.94;

export function eyeHeightOf(
    { height, eyeHeights }: WalkSettings,
    preset: EyeHeightPreset,
): number {
    return eyeHeights[preset] ?? Math.round(height * EYES_AT);
}

/** The standing eye height follows from the new height, also after typing one. */
export function withHeight(
    settings: WalkSettings,
    text: string,
): WalkSettings | undefined {
    const height = read(text, limits.bodyHeight);

    return height === undefined
        ? undefined
        : { height, eyeHeights: { ...settings.eyeHeights, standing: null } };
}

export function withEyeHeight(
    settings: WalkSettings,
    preset: EyeHeightPreset,
    text: string,
): WalkSettings | undefined {
    const eyeHeight = read(text, limits.eyeHeight);

    return eyeHeight === undefined
        ? undefined
        : {
              ...settings,
              eyeHeights: { ...settings.eyeHeights, [preset]: eyeHeight },
          };
}

/** Settings that were stored in a browser, unless something is wrong. */
export function readWalkSettings(stored: unknown): WalkSettings | undefined {
    const { height, eyeHeights } = (stored ?? {}) as Partial<WalkSettings>;
    const { standing, seated, child, wheelchair } = (eyeHeights ??
        {}) as Partial<WalkSettings['eyeHeights']>;

    return isWithin(height, limits.bodyHeight) &&
        (standing === null || isWithin(standing, limits.eyeHeight)) &&
        isWithin(seated, limits.eyeHeight) &&
        isWithin(child, limits.eyeHeight) &&
        isWithin(wheelchair, limits.eyeHeight)
        ? { height, eyeHeights: { standing, seated, child, wheelchair } }
        : undefined;
}

function read(text: string, range: Range): number | undefined {
    const value = parseHeight(text);

    return isWithin(value, range) ? value : undefined;
}

function isWithin(value: unknown, { min, max }: Range): value is number {
    return (
        Number.isInteger(value) && min <= Number(value) && max >= Number(value)
    );
}
