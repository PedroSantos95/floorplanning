import { t } from '../../../lib/i18n.ts';
import type { ItemRefusal } from '../../model/editItems.ts';

export function itemRefusedText(refused: ItemRefusal): string {
    return refused === 'outside'
        ? t('editor.wall_outside')
        : t('editor.items_too_many');
}
