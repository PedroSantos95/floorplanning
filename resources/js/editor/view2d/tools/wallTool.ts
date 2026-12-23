import type { ComputedRef } from 'vue';
import { computed, shallowRef } from 'vue';
import { t } from '../../../lib/i18n.ts';
import { formatLength } from '../../format.ts';
import type { Point } from '../../model/geometry.ts';
import { direction, distance, pointAt } from '../../model/geometry.ts';
import { parseLength } from '../../model/length.ts';
import type { Snap } from '../../model/snapping.ts';
import { snap, withoutSnapping } from '../../model/snapping.ts';
import { toScreen } from '../../model/viewport.ts';
import { drawWall } from '../../model/walls.ts';
import { lostText } from './openingTexts.ts';
import type { PlanPointer, Tool, ToolContext, ToolHint } from './tool.ts';

/** How far the pointer is pulled to a corner, wall or direction, in pixels. */
export const SNAP_PIXELS = 12;

/** Until it moves this far from the last corner, the pointer has no direction. */
const STILL_PIXELS = 5;
const DRAG_PIXELS = 10;
const DOUBLE_CLICK_MS = 400;

/** The wall as it would be drawn now. */
export type WallPreview = {
    from: Point;
    to: Point;
    length: number;
    thickness: number;
};

export type WallTool = Tool & {
    /** The first corner of the run is placed. */
    from: ComputedRef<Point | undefined>;
    preview: ComputedRef<WallPreview | undefined>;
    snapped: ComputedRef<Snap | undefined>;
    /** What the user has typed as the length. */
    typed: Readonly<{ value: string }>;
};

/**
 * Draws walls one after the other. The first click places a corner, every
 * further one a wall that starts where the last one ended.
 */
export function createWallTool({
    store,
    settings,
    view,
    glide,
}: ToolContext): WallTool {
    /** The corners of this run. `undone` holds those that redo brings back. */
    const run = shallowRef<{ corners: Point[]; undone: Point[] }>();
    const pointer = shallowRef<PlanPointer>();
    const typed = shallowRef('');
    const problem = shallowRef<string>();
    /**
     * Where the pointer placed the last corner, until it moves away. Snapping
     * can put the corner itself some pixels further.
     */
    const placedAt = shallowRef<Point>();

    let pressed: PlanPointer | undefined;
    let dragStart: PlanPointer | undefined;

    const from = computed(() => run.value?.corners.at(-1));

    const snapped = computed(() => {
        if (!pointer.value) {
            return undefined;
        }

        return pointer.value.alt
            ? withoutSnapping(pointer.value.plan)
            : snap({
                  pointer: pointer.value.plan,
                  plan: store.plan.value,
                  from: from.value,
                  tolerance: SNAP_PIXELS / view.value.scale,
              });
    });

    const isStill = computed(
        () =>
            !from.value ||
            !pointer.value ||
            placedAt.value !== undefined ||
            distance(toScreen(view.value, from.value), pointer.value.screen) <
                STILL_PIXELS,
    );

    const preview = computed((): WallPreview | undefined => {
        if (!from.value || !snapped.value || isStill.value) {
            return undefined;
        }

        const towards = direction(from.value, snapped.value.point);

        if (!towards) {
            return undefined;
        }

        const length = parseLength(typed.value);
        const to = length
            ? pointAt(from.value, towards, length)
            : snapped.value.point;

        return {
            from: from.value,
            to,
            length: length ?? distance(from.value, to),
            thickness: settings.wallThickness,
        };
    });

    const hint = computed((): ToolHint => {
        if (problem.value) {
            return { text: problem.value, isProblem: true };
        }

        if (!run.value) {
            return { text: t('editor.wall_start') };
        }

        if (!typed.value) {
            return {
                text:
                    run.value.corners.length > 1
                        ? t('editor.wall_next')
                        : t('editor.wall_end'),
            };
        }

        const length = parseLength(typed.value);

        return {
            text: !length
                ? t('editor.wall_not_a_length')
                : preview.value
                  ? t('editor.wall_typed', { length: formatLength(length) })
                  : t('editor.wall_no_direction'),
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

    const stop = () => {
        run.value = undefined;
        typed.value = '';
        problem.value = undefined;
    };

    const draw = () => {
        const wasTyped = typed.value !== '';

        if (wasTyped && !parseLength(typed.value)) {
            problem.value = t('editor.wall_not_a_length');

            return;
        }

        if (!run.value || !preview.value) {
            problem.value = t('editor.wall_no_direction');

            return;
        }

        const drawn = drawWall(
            store.plan.value,
            preview.value.from,
            preview.value.to,
            {
                thickness: settings.wallThickness,
                height: settings.wallHeight,
            },
        );

        if ('refused' in drawn) {
            problem.value = t(`editor.wall_${drawn.refused}`);

            return;
        }

        // The new wall can cut through a door or window that has no room left.
        const lost = lostText(store.plan.value, drawn.plan);

        store.run(() => ({ plan: drawn.plan }));

        if (drawn.closedLoop) {
            stop();
            problem.value = lost;

            return;
        }

        const { x, y } = drawn.end;

        run.value = { corners: [...run.value.corners, { x, y }], undone: [] };
        typed.value = '';
        problem.value = lost;
        placedAt.value = pointer.value?.screen;

        // The pointer is not at the end of a typed wall. Bring the end to the
        // pointer, so that moving it down again means a wall that goes down.
        if (wasTyped && pointer.value) {
            const { screen } = pointer.value;

            glide({ x, y }, screen);
            pointer.value = { ...pointer.value, plan: { x, y } };
        }
    };

    return {
        from,
        preview,
        snapped,
        typed,
        hint,
        pointerDown(at) {
            const isDoubleClick =
                pressed !== undefined &&
                at.time - pressed.time < DOUBLE_CLICK_MS &&
                distance(at.screen, pressed.screen) < STILL_PIXELS;

            pressed = at;
            follow(at);
            problem.value = undefined;

            if (isDoubleClick) {
                stop();
            } else if (!run.value) {
                run.value = { corners: [snapped.value!.point], undone: [] };
                placedAt.value = at.screen;
                dragStart = at;
            } else if (isStill.value) {
                // A click on the last corner is a slow double click.
                stop();
            } else {
                draw();
            }
        },
        pointerMove: follow,
        pointerUp(at) {
            // Pressing, dragging and releasing draws the first wall too.
            if (
                dragStart &&
                distance(at.screen, dragStart.screen) > DRAG_PIXELS
            ) {
                follow(at);
                draw();
            }

            dragStart = undefined;
        },
        pointerLeave() {
            if (!run.value) {
                pointer.value = undefined;
            }
        },
        keyDown({ key }) {
            if (!run.value) {
                return false;
            }

            if (key === 'Escape') {
                if (typed.value) {
                    typed.value = '';
                    problem.value = undefined;
                } else {
                    stop();
                }

                return true;
            }

            if (key === 'Enter') {
                if (typed.value) {
                    draw();
                }

                return true;
            }

            if (key === 'Backspace') {
                typed.value = typed.value.slice(0, -1);
                problem.value = undefined;

                return true;
            }

            if (/^[\d.,]$/.test(key) || (typed.value && /^[cm]$/i.test(key))) {
                typed.value = (typed.value + key).slice(0, 10);
                problem.value = undefined;

                return true;
            }

            return false;
        },
        undo() {
            if (!run.value) {
                return false;
            }

            const { corners, undone } = run.value;
            const last = corners.at(-1)!;

            typed.value = '';
            problem.value = undefined;
            placedAt.value = undefined;

            if (corners.length === 1) {
                // Only the first corner is there, and it is not in the plan.
                stop();
            } else if (store.undo()) {
                run.value = {
                    corners: corners.slice(0, -1),
                    undone: [...undone, last],
                };
            }

            return true;
        },
        redo() {
            const next = run.value?.undone.at(-1);

            if (!run.value || !next) {
                return false;
            }

            typed.value = '';
            problem.value = undefined;
            placedAt.value = undefined;

            if (store.redo()) {
                run.value = {
                    corners: [...run.value.corners, next],
                    undone: run.value.undone.slice(0, -1),
                };
            }

            return true;
        },
    };
}
