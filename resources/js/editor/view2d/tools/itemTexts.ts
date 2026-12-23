import { t } from '../../../lib/i18n.ts';
import type { ItemRefusal } from '../../model/editItems.ts';
import type { ItemAxis } from '../../model/itemSize.ts';
import type { Range } from '../../model/library.ts';

export function itemRefusedText(refused: ItemRefusal): string {
    return refused === 'outside'
        ? t('editor.wall_outside')
        : t('editor.items_too_many');
}

/** An item whose size was not allowed. */
export type HeldSize = {
    name: string;
    /** What it can be now, which is less than its limits in proportion. */
    range: Range;
    limits: Range;
};

/** More names than this do not fit in the line of help. */
const MOST_NAMES = 3;

/** Say between which sizes something has to be, after a size was corrected. */
export function heldSizeText(
    axis: ItemAxis,
    held: readonly HeldSize[],
    isOneOfSeveral = false,
): string {
    const size = t(`editor.${axis}`);

    if (isOneOfSeveral) {
        const ranges = [
            ...new Set(
                held.map(({ name, range }) => `${name} ${rangeText(range)}`),
            ),
        ];

        return t('editor.item_sizes_held', {
            size,
            ranges:
                ranges.slice(0, MOST_NAMES).join(', ') +
                (ranges.length > MOST_NAMES ? ', …' : ''),
        });
    }

    const [{ range, limits }] = held;

    return range.min === limits.min && range.max === limits.max
        ? t('editor.item_size_held', { size, range: rangeText(range) })
        : t('editor.item_size_held_in_proportion', {
              size,
              range: rangeText(range),
              limits: rangeText(limits),
          });
}

function rangeText({ min, max }: Range): string {
    return t('editor.centimetre_range', { min: min / 10, max: max / 10 });
}
