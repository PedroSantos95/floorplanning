import { t } from '../../../lib/i18n.ts';
import type { OpeningRefusal } from '../../model/openings.ts';
import { lostOpenings } from '../../model/openings.ts';
import type { Plan } from '../../model/plan.ts';

/** How close the pointer has to be to a wall to put a door or window on it. */
export const OPENING_REACH_PIXELS = 30;

export function refusedText(refused: OpeningRefusal): string {
    return t(`editor.opening_${refused}`);
}

/** What to tell when a change to the walls has removed doors or windows. */
export function lostText(before: Plan, after: Plan): string | undefined {
    const lost = lostOpenings(before, after);

    if (lost.length === 0) {
        return undefined;
    }

    return lost.length === 1
        ? t(`editor.opening_lost_${lost[0].type}`)
        : t('editor.opening_lost_several', { count: lost.length });
}
