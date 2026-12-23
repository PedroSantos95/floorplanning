import type { ComputedRef } from 'vue';
import { computed, shallowRef } from 'vue';
import { t } from '../../../lib/i18n.ts';
import { formatLength } from '../../format.ts';
import type { Point } from '../../model/geometry.ts';
import { add, distance, roundPoint, subtract } from '../../model/geometry.ts';
import { parseLength } from '../../model/length.ts';
import type { PlanImage } from '../../model/planImage.ts';
import {
    imageToPlan,
    isOnImage,
    measureOnImage,
    moveImage,
    parseDegrees,
    planToImage,
    rotateImage,
    setImageHidden,
    setImageOpacity,
    setImageScale,
    shownScale,
} from '../../model/planImage.ts';
import type { PlanDetection } from '../../store/detection.ts';
import { toPlan, toScreen } from '../../model/viewport.ts';
import type { PlanPointer, Tool, ToolContext, ToolHint } from './tool.ts';

/** How far from a point or the round handle a press still takes it. */
const REACH_PIXELS = 12;

/** Between the top of the image and the handle that turns it. */
const HANDLE_PIXELS = 32;

/** The image is pulled to straight and to 45 degrees from this close. */
const SNAP_DEGREES = 2;

const NUDGE = 10;
const LARGE_NUDGE = 100;

const ARROWS: Record<string, Point> = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
};

/**
 * - `scale`: click two points and type the distance between them.
 * - `check`: click two points and read the distance between them.
 * - `adjust`: drag and turn the image. In no other mode the image moves.
 */
export type ImageMode = 'scale' | 'check' | 'adjust';

export type ImageTool = Tool & {
    image: Readonly<{ value: PlanImage | undefined }>;
    /** Being uploaded or removed. */
    isBusy: Readonly<{ value: boolean }>;
    mode: ComputedRef<ImageMode | undefined>;
    /** Start a mode, or end it when it is the current one. */
    toggle: (mode: ImageMode) => void;
    /** The line between the two points, on the plan. It follows the pointer. */
    line: ComputedRef<{ start: Point; end?: Point } | undefined>;
    /** Both points are placed. */
    isLineDone: ComputedRef<boolean>;
    /** The length of the line at the scale of the image. */
    length: ComputedRef<number | undefined>;
    /** The round handle that turns the image, on the plan. */
    handle: ComputedRef<Point | undefined>;
    upload: (file: File) => Promise<void>;
    removeImage: () => Promise<void>;
    /** These return false when the text cannot be used. */
    setDistance: (text: string) => boolean;
    setRotation: (text: string) => boolean;
    setOpacity: (percent: number) => void;
    /** The slider is let go, so the next change is a new step in undo. */
    endOpacity: () => void;
    setHidden: (hidden: boolean) => void;
    detection: PlanDetection;
};

type Drag = {
    kind: 'move' | 'turn';
    base: PlanImage;
    /** Where it was pressed. */
    from: PlanPointer;
    group: symbol;
};

/** The image under the plan: upload, scale, check, move, turn and remove. */
export function createImageTool({
    store,
    view,
    fit,
    centre,
    detection,
}: ToolContext): ImageTool {
    const image = store.planImage;
    const chosen = shallowRef<ImageMode>();
    /** In pixels of the image, so that they stay on it when it moves. */
    const points = shallowRef<readonly Point[]>([]);
    const pointer = shallowRef<PlanPointer>();
    const drag = shallowRef<Drag>();
    const problem = shallowRef<string>();
    const news = shallowRef<string>();
    /** The point that is being dragged. */
    const held = shallowRef<number>();
    /** A point was placed and the button is still down. */
    const isPlacing = shallowRef(false);
    let nudges: symbol | undefined;
    let fades: symbol | undefined;

    const mode = computed(() =>
        image.value && !image.value.placement.hidden ? chosen.value : undefined,
    );

    const pickPoints = computed(
        () => mode.value === 'scale' || mode.value === 'check',
    );

    const start = (next: ImageMode | undefined) => {
        chosen.value = next;
        points.value = [];
        held.value = undefined;
        isPlacing.value = false;
        drag.value = undefined;
        problem.value = undefined;
        news.value = undefined;
        nudges = undefined;
    };

    // Without a scale there is nothing else to do first.
    if (image.value && image.value.placement.mmPerPixel === null) {
        start('scale');
    }

    const change = (
        edit: (current: PlanImage) => PlanImage,
        group?: symbol,
    ): boolean =>
        store.run(
            ({ planImage }) => ({ planImage: planImage && edit(planImage) }),
            group,
        );

    /** The points, with the pointer in place of the second one until then. */
    const ends = computed((): readonly Point[] => {
        if (points.value.length !== 1 || !pointer.value || !image.value) {
            return points.value;
        }

        return [points.value[0], planToImage(image.value, pointer.value.plan)];
    });

    const line = computed(() => {
        const [from, to] = ends.value;
        const current = image.value;

        return pickPoints.value && current && from
            ? {
                  start: imageToPlan(current, from),
                  end: to && imageToPlan(current, to),
              }
            : undefined;
    });

    const isLineDone = computed(
        () => pickPoints.value && points.value.length === 2 && !isPlacing.value,
    );

    const length = computed(() => {
        const [from, to] = ends.value;

        return image.value && from && to
            ? measureOnImage(image.value, from, to)
            : undefined;
    });

    const handle = computed(() => {
        const current = image.value;

        return current && mode.value === 'adjust'
            ? imageToPlan(current, {
                  x: current.width / 2,
                  y: -HANDLE_PIXELS / view.value.scale / shownScale(current),
              })
            : undefined;
    });

    const isNear = (at: PlanPointer, place: Point) =>
        distance(at.screen, toScreen(view.value, place)) <= REACH_PIXELS;

    const pointAt = (at: PlanPointer) => {
        const index = points.value.findIndex(
            (point) =>
                image.value && isNear(at, imageToPlan(image.value, point)),
        );

        return index < 0 ? undefined : index;
    };

    const cursor = computed(() => {
        const at = pointer.value;

        if (drag.value) {
            return 'grabbing';
        }

        if (pickPoints.value) {
            return isLineDone.value && at && pointAt(at) !== undefined
                ? 'grab'
                : 'crosshair';
        }

        if (mode.value !== 'adjust' || !at || !image.value) {
            return 'default';
        }

        return handle.value && isNear(at, handle.value)
            ? 'grab'
            : isOnImage(image.value, at.plan)
              ? 'move'
              : 'default';
    });

    const hint = computed((): ToolHint => {
        if (problem.value) {
            return { text: problem.value, isProblem: true };
        }

        if (store.isImageBusy.value) {
            return { text: t('plan_image.working') };
        }

        if (!image.value) {
            return { text: t('plan_image.hint_none') };
        }

        const count = points.value.length;

        if (mode.value === 'scale') {
            return {
                text: [
                    t('plan_image.hint_scale_start'),
                    t('plan_image.hint_scale_end'),
                    t('plan_image.hint_scale_type'),
                ][count],
            };
        }

        if (mode.value === 'check') {
            return {
                text:
                    count === 2 && length.value !== undefined
                        ? t('plan_image.hint_check_done', {
                              length: formatLength(length.value),
                          })
                        : count === 1
                          ? t('plan_image.hint_check_end')
                          : t('plan_image.hint_check_start'),
            };
        }

        if (mode.value === 'adjust') {
            return { text: t('plan_image.hint_adjust') };
        }

        return {
            text:
                news.value ??
                (image.value.placement.hidden
                    ? t('plan_image.hint_hidden')
                    : t('plan_image.hint_idle')),
        };
    });

    const place = (at: PlanPointer) => {
        const current = image.value!;

        if (!isOnImage(current, at.plan)) {
            problem.value = t('plan_image.outside');

            return;
        }

        const point = planToImage(current, at.plan);

        // A third point begins a new line.
        points.value =
            points.value.length === 1 ? [points.value[0], point] : [point];
    };

    const followDrag = ({ kind, base, from, group }: Drag, at: PlanPointer) => {
        if (kind === 'move') {
            const by = subtract(at.plan, from.plan);

            change(() => moveImage(base, add(base.placement, by)), group);

            return;
        }

        const turned =
            base.placement.rotation +
            directionOf(base, at.plan) -
            directionOf(base, from.plan);
        const straight = Math.round(turned / 45) * 45;
        const snaps = !at.alt && Math.abs(turned - straight) <= SNAP_DEGREES;

        change(() => rotateImage(base, snaps ? straight : turned), group);
    };

    return {
        image,
        isBusy: store.isImageBusy,
        detection,
        mode,
        line,
        isLineDone,
        length,
        handle,
        cursor,
        hint,
        toggle(next) {
            start(mode.value === next ? undefined : next);
        },
        pointerDown(at) {
            pointer.value = at;
            problem.value = undefined;
            news.value = undefined;
            nudges = undefined;

            if (pickPoints.value) {
                held.value = isLineDone.value ? pointAt(at) : undefined;

                if (held.value === undefined) {
                    place(at);
                    isPlacing.value = true;
                }

                return;
            }

            if (mode.value !== 'adjust' || !image.value) {
                return;
            }

            const turns = handle.value && isNear(at, handle.value);

            if (turns || isOnImage(image.value, at.plan)) {
                drag.value = {
                    kind: turns ? 'turn' : 'move',
                    base: image.value,
                    from: at,
                    group: Symbol('image'),
                };
            }
        },
        pointerMove(at) {
            pointer.value = at;

            if (drag.value) {
                followDrag(drag.value, at);
            } else if (
                held.value !== undefined &&
                image.value &&
                isOnImage(image.value, at.plan)
            ) {
                points.value = points.value.with(
                    held.value,
                    planToImage(image.value, at.plan),
                );
            }
        },
        pointerUp() {
            drag.value = undefined;
            held.value = undefined;
            isPlacing.value = false;
        },
        pointerLeave() {
            pointer.value = undefined;
        },
        keyDown({ key, shiftKey }) {
            if (key === 'Escape') {
                if (drag.value) {
                    store.cancel(drag.value.group);
                    drag.value = undefined;
                } else if (points.value.length > 0) {
                    points.value = [];
                    held.value = undefined;
                    problem.value = undefined;
                } else if (mode.value) {
                    start(undefined);
                } else {
                    return false;
                }

                return true;
            }

            if (mode.value === 'adjust' && ARROWS[key] && !drag.value) {
                const step = shiftKey ? LARGE_NUDGE : NUDGE;
                const { x, y } = ARROWS[key];

                nudges ??= Symbol('nudge');
                change(
                    (current) =>
                        moveImage(
                            current,
                            add(current.placement, {
                                x: x * step,
                                y: y * step,
                            }),
                        ),
                    nudges,
                );

                return true;
            }

            return false;
        },
        undo() {
            if (drag.value) {
                return true;
            }

            nudges = undefined;

            // The points are not in the plan yet, so they go first.
            if (points.value.length === 0) {
                return false;
            }

            points.value = points.value.slice(0, -1);
            problem.value = undefined;

            return true;
        },
        redo: () => drag.value !== undefined,
        async upload(file) {
            start(undefined);
            problem.value = await store.uploadPlanImage(
                file,
                roundPoint(toPlan(view.value, centre())),
            );

            if (!problem.value) {
                start('scale');
                fit();
            }
        },
        async removeImage() {
            start(undefined);
            problem.value = await store.removePlanImage();
        },
        setDistance(text) {
            const millimetres = parseLength(text);
            const [from, to] = points.value;

            if (!image.value || !to) {
                return false;
            }

            if (!millimetres) {
                problem.value = t('editor.wall_not_a_length');

                return false;
            }

            const scaled = setImageScale(image.value, from, to, millimetres);

            if (typeof scaled === 'string') {
                problem.value = t(`plan_image.${scaled}`);

                return false;
            }

            change(() => scaled);
            start(undefined);
            news.value = t('plan_image.hint_scale_set');
            fit();

            return true;
        },
        setRotation(text) {
            const degrees = parseDegrees(text);

            if (degrees === undefined) {
                problem.value = t('plan_image.not_degrees');

                return false;
            }

            problem.value = undefined;
            change((current) => rotateImage(current, degrees));

            return true;
        },
        setOpacity(percent) {
            fades ??= Symbol('opacity');
            change((current) => setImageOpacity(current, percent), fades);
        },
        endOpacity() {
            fades = undefined;
        },
        setHidden(hidden) {
            start(undefined);
            change((current) => setImageHidden(current, hidden));
        },
    };
}

/** Degrees clockwise from straight up, seen from the centre of the image. */
function directionOf({ placement }: PlanImage, point: Point): number {
    const { x, y } = subtract(point, placement);

    return (Math.atan2(x, -y) * 180) / Math.PI;
}
