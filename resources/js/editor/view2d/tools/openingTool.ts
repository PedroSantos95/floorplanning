import type { ComputedRef } from 'vue';
import { computed, shallowRef } from 'vue';
import { t } from '../../../lib/i18n.ts';
import type { Point } from '../../model/geometry.ts';
import { distance } from '../../model/geometry.ts';
import type { LooseOpening, PlacedOpening } from '../../model/openings.ts';
import { NEW_OPENING, newOpeningAt, wallNear } from '../../model/openings.ts';
import type { Opening } from '../../model/plan.ts';
import { randomId } from '../../model/walls.ts';
import { OPENING_REACH_PIXELS, refusedText } from './openingTexts.ts';
import type { PlanPointer, Tool, ToolContext, ToolHint } from './tool.ts';
import { SNAP_PIXELS } from './wallTool.ts';

/** After a click, the next preview waits until the pointer moves this far. */
const STILL_PIXELS = 5;

export type OpeningTool = Tool & {
    /** The door or window as it would be placed now. */
    preview: ComputedRef<PlacedOpening | undefined>;
};

/** Places doors or windows. Every click on a wall adds one. */
export function createOpeningTool(
    type: Opening['type'],
    { store, view }: ToolContext,
): OpeningTool {
    const pointer = shallowRef<PlanPointer>();
    const placedAt = shallowRef<Point>();

    const loose = (id: string): LooseOpening =>
        type === 'door'
            ? {
                  id,
                  type,
                  ...NEW_OPENING.door,
                  hinge: 'left',
                  swing: 'right',
              }
            : { id, type, ...NEW_OPENING.window };

    const found = computed(() => {
        const at = pointer.value;

        if (!at || placedAt.value) {
            return undefined;
        }

        const pixel = 1 / view.value.scale;
        const plan = store.plan.value;
        const wallId = wallNear(plan, at.plan, OPENING_REACH_PIXELS * pixel);

        return (
            wallId &&
            newOpeningAt(
                plan,
                loose('preview'),
                wallId,
                at.plan,
                at.alt ? undefined : SNAP_PIXELS * pixel,
            )
        );
    });

    const preview = computed(() =>
        found.value && 'opening' in found.value ? found.value : undefined,
    );

    const hint = computed((): ToolHint => {
        if (found.value && 'refused' in found.value) {
            return { text: refusedText(found.value.refused), isProblem: true };
        }

        if (preview.value?.limit) {
            return { text: refusedText(preview.value.limit), isProblem: true };
        }

        if (preview.value) {
            return { text: t('editor.opening_place') };
        }

        return {
            text:
                store.plan.value.walls.length === 0
                    ? t('editor.opening_no_walls')
                    : t(`editor.opening_start_${type}`),
        };
    });

    const follow = (at: PlanPointer) => {
        pointer.value = at;

        if (
            placedAt.value &&
            distance(at.screen, placedAt.value) >= STILL_PIXELS
        ) {
            placedAt.value = undefined;
        }
    };

    return {
        preview,
        hint,
        pointerDown(at) {
            follow(at);

            const placed = preview.value;

            if (!placed) {
                return;
            }

            const opening = { ...placed.opening, id: randomId() };

            store.run(({ plan }) => ({
                plan: { ...plan, openings: [...plan.openings, opening] },
            }));
            placedAt.value = at.screen;
        },
        pointerMove: follow,
        pointerLeave() {
            pointer.value = undefined;
        },
    };
}
