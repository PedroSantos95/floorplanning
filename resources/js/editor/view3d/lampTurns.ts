/** How many lamps throw shadows at once. */
export const SHADOW_LAMPS = 3;

/** How long a lamp takes to get its shadows or to lose them, in milliseconds. */
const FADE = 250;

/** A longer gap between two frames counts as this, in milliseconds. */
const LONGEST_STEP = 50;

/**
 * How much farther than another a lamp with shadows may be and still keep them.
 * Without this two lamps at the same distance would take turns all the time.
 */
const KEEPS = 1.2;

/** One place for a lamp with shadows. */
export type Turn = {
    lamp: string | undefined;
    /** How much of the light of the lamp has shadows, from 0 to 1. */
    share: number;
};

export type LampTurns = {
    readonly turns: readonly Turn[];
    /** Say which lamps should have shadows. The rest happens in `step`. */
    want: (lamps: readonly string[]) => void;
    /**
     * Go on fading, before a frame. A lamp that gets a turn starts at 0, so its
     * shadows can be drawn before anyone sees them.
     *
     * @returns whether it has not finished, so another frame is needed.
     */
    step: (now: number) => boolean;
};

/** The lamps that are nearest, with a preference for those that `had` a turn. */
export function nearestLamps(
    lamps: readonly { id: string; distance: number }[],
    had: ReadonlySet<string>,
): string[] {
    const rank = ({ id, distance }: { id: string; distance: number }) =>
        had.has(id) ? distance / KEEPS : distance;

    return [...lamps]
        .sort((a, b) => rank(a) - rank(b))
        .slice(0, SHADOW_LAMPS)
        .map(({ id }) => id);
}

/**
 * Lets the few places with shadows go from lamp to lamp without a jump. The old
 * lamp first loses its shadows bit by bit, and then the new one gets its own.
 */
export function createLampTurns(): LampTurns {
    const turns: Turn[] = Array.from({ length: SHADOW_LAMPS }, () => ({
        lamp: undefined,
        share: 0,
    }));
    let wanted: readonly string[] = [];
    let last: number | undefined;

    return {
        turns,
        want(lamps) {
            wanted = lamps.slice(0, SHADOW_LAMPS);
        },
        step(now) {
            const passed =
                last === undefined ? 0 : Math.min(now - last, LONGEST_STEP);
            const change = passed / FADE;

            for (const turn of turns) {
                if (turn.lamp !== undefined && !wanted.includes(turn.lamp)) {
                    turn.share = Math.max(0, turn.share - change);

                    if (turn.share === 0) {
                        turn.lamp = undefined;
                    }
                } else if (turn.lamp !== undefined) {
                    turn.share = Math.min(1, turn.share + change);
                }
            }

            for (const lamp of wanted) {
                const free = turns.find((turn) => turn.lamp === undefined);

                if (free && !turns.some((turn) => turn.lamp === lamp)) {
                    Object.assign(free, { lamp, share: 0 });
                }
            }

            const isMoving =
                turns.some(
                    ({ lamp, share }) =>
                        lamp !== undefined &&
                        (share < 1 || !wanted.includes(lamp)),
                ) ||
                wanted.some(
                    (lamp) => !turns.some((turn) => turn.lamp === lamp),
                );

            last = isMoving ? now : undefined;

            return isMoving;
        },
    };
}
