import { t } from '../lib/i18n.ts';
import type { Warning, WarningKind } from './model/warnings.ts';

type Text = (names: string[], room: string | undefined) => string;

/**
 * The sentence for each kind. `names` are of what the warning is about, and
 * `room` is the name of the room, which many rooms do not have.
 */
const TEXTS: Record<WarningKind, Text> = {
    item_overlaps_wall: ([item]) => t('fit.item_overlaps_wall', { item }),
    items_overlap: ([item, other]) => t('fit.items_overlap', { item, other }),
    item_blocks_door: ([item], room) =>
        room
            ? t('fit.item_blocks_door', { item, room })
            : t('fit.item_blocks_a_door', { item }),
    room_has_no_door: (_, room) =>
        room
            ? t('fit.room_has_no_door', { room })
            : t('fit.a_room_has_no_door'),
    room_cannot_be_entered: (_, room) =>
        room
            ? t('fit.room_cannot_be_entered', { room })
            : t('fit.a_room_cannot_be_entered'),
    floor_cannot_be_reached: (_, room) =>
        room
            ? t('fit.floor_cannot_be_reached', { room })
            : t('fit.floor_of_a_room_cannot_be_reached'),
};

/** The warning in words, such as «Sofa overlaps Table». */
export function warningText(
    { kind, about, roomName }: Warning,
    nameOf: (selected: Warning['about'][number]) => string,
): string {
    return TEXTS[kind](about.map(nameOf), roomName);
}
