import type { ComputedRef } from 'vue';
import { computed, shallowRef } from 'vue';
import { t } from '../../../lib/i18n.ts';
import type { Point, Segment } from '../../model/geometry.ts';
import { distance, roundPoint } from '../../model/geometry.ts';
import {
    addMeasurement,
    clearMeasurements,
    measurementsOf,
} from '../../model/measurements.ts';
import { clearDistance, snapMeasure } from '../../model/measureSnap.ts';
import type { Snap } from '../../model/snapping.ts';
import type { PlanPointer, Tool, ToolContext, ToolHint } from './tool.ts';
import { SNAP_PIXELS } from './wallTool.ts';

const DRAG_PIXELS = 10;
const STILL_PIXELS = 5;
const DOUBLE_CLICK_MS = 400;

export type MeasureTool = Tool & {
    /** What a click would add, or the line to the pointer. */
    line: ComputedRef<Segment | undefined>;
    /** The first point is placed. */
    from: Readonly<{ value: Point | undefined }>;
    snapped: ComputedRef<Snap | undefined>;
    /** How many measurements the home has. */
    count: ComputedRef<number>;
    clear: () => void;
};

/**
 * Measures between two points. Away from anything to snap to, one click between
 * two walls measures the clear distance between them. A drag from there, or Alt,
 * starts at the pointer instead.
 */
export function createMeasureTool({
    store,
    view,
    library,
}: ToolContext): MeasureTool {
    const from = shallowRef<Point>();
    const pointer = shallowRef<PlanPointer>();
    const problem = shallowRef<string>();
    /** The button is down. `gap` is the clear distance that was under it. */
    const press = shallowRef<{ at: PlanPointer; gap?: Segment }>();
    let pressed: PlanPointer | undefined;

    const snapAt = (at: PlanPointer): Snap =>
        snapMeasure({
            pointer: at.plan,
            from: from.value,
            plan: store.plan.value,
            items: store.items.value,
            models: library,
            tolerance: SNAP_PIXELS / view.value.scale,
            isStraight: at.shift,
            isFree: at.alt,
        });

    const found = computed(() => pointer.value && snapAt(pointer.value));

    const gap = computed(() => {
        if (press.value) {
            return press.value.gap;
        }

        return !from.value &&
            pointer.value &&
            !pointer.value.alt &&
            found.value?.kind === 'none'
            ? clearDistance(store.plan.value, pointer.value.plan)
            : undefined;
    });

    const line = computed(() => {
        const [start, end] = [from.value, found.value?.point];

        if (!start) {
            return gap.value;
        }

        return end && distance(start, end) > 0 ? { start, end } : undefined;
    });

    const hint = computed((): ToolHint => {
        if (problem.value) {
            return { text: problem.value, isProblem: true };
        }

        return {
            text: from.value
                ? t('editor.measure_end')
                : t('editor.measure_start'),
        };
    });

    const add = ({ start, end }: Segment) => {
        const added = addMeasurement(store.plan.value, start, end);

        if ('plan' in added) {
            store.run(() => added);
            from.value = undefined;
        } else if (added.refused !== 'same_place') {
            problem.value =
                added.refused === 'outside'
                    ? t('editor.wall_outside')
                    : t('editor.measure_too_many');
        }
    };

    const stop = () => {
        from.value = undefined;
        press.value = undefined;
        problem.value = undefined;
    };

    /** Pressing, dragging and releasing measures too. */
    const isDrag = (at: PlanPointer) =>
        press.value !== undefined &&
        distance(at.screen, press.value.at.screen) > DRAG_PIXELS;

    const follow = (at: PlanPointer) => {
        pointer.value = at;

        if (press.value?.gap && isDrag(at)) {
            from.value = roundPoint(press.value.at.plan);
            press.value = { at: press.value.at };
        }
    };

    return {
        line,
        from,
        // A clear distance shows by itself where it ends.
        snapped: computed(() => (gap.value ? undefined : found.value)),
        count: computed(() => measurementsOf(store.plan.value).length),
        clear() {
            stop();
            store.run(({ plan }) => ({ plan: clearMeasurements(plan) }));
        },
        hint,
        pointerDown(at) {
            const isDoubleClick =
                pressed !== undefined &&
                at.time - pressed.time < DOUBLE_CLICK_MS &&
                distance(at.screen, pressed.screen) < STILL_PIXELS;

            pressed = at;
            pointer.value = at;
            problem.value = undefined;

            if (isDoubleClick) {
                return;
            }

            if (from.value) {
                add({ start: from.value, end: snapAt(at).point });
            } else if (gap.value) {
                press.value = { at, gap: gap.value };
            } else {
                press.value = { at };
                from.value = snapAt(at).point;
            }
        },
        pointerMove: follow,
        pointerUp(at) {
            follow(at);

            const ended = press.value;
            const isDragged = isDrag(at);

            press.value = undefined;

            if (ended?.gap) {
                add(ended.gap);
            } else if (from.value && isDragged) {
                add({ start: from.value, end: snapAt(at).point });
            }
        },
        pointerLeave() {
            if (!from.value) {
                pointer.value = undefined;
            }
        },
        keyDown({ key }) {
            if (key !== 'Escape' || !(from.value || press.value)) {
                return false;
            }

            stop();

            return true;
        },
        undo() {
            problem.value = undefined;

            if (!from.value && !press.value) {
                return false;
            }

            // The first point is not in the plan yet, so it goes first.
            stop();

            return true;
        },
    };
}
