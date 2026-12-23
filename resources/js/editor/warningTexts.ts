import { t } from '../lib/i18n.ts';
import type { Warning, WarningKind } from './model/warnings.ts';

/** The sentence for each kind. `names` are of what the warning is about. */
const TEXTS: Record<WarningKind, (names: string[]) => string> = {
    item_overlaps_wall: ([item]) => t('fit.item_overlaps_wall', { item }),
    items_overlap: ([item, other]) => t('fit.items_overlap', { item, other }),
};

/** The warning in words, such as «Sofa overlaps Table». */
export function warningText(
    { kind, about }: Warning,
    nameOf: (selected: Warning['about'][number]) => string,
): string {
    return TEXTS[kind](about.map(nameOf));
}
