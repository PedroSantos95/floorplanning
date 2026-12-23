import type { ComputedRef } from 'vue';
import { computed, shallowRef } from 'vue';
import { t } from '../../../lib/i18n.ts';
import type { HomeDocuments } from '../../model/documents.ts';
import type { EditRefusal, WallEdit, WallEnd } from '../../model/editWalls.ts';
import { setWallLength, setWallSize } from '../../model/editWalls.ts';
import type { Bounds, Point, Segment } from '../../model/geometry.ts';
import {
    boundsOf,
    direction,
    distance,
    dot,
    middle,
    roundPoint,
    scale,
    subtract,
} from '../../model/geometry.ts';
import {
    parseLength,
    parseOpeningSize,
    parseThickness,
} from '../../model/length.ts';
import type {
    OpeningEdit,
    OpeningRefusal,
    OpeningSize,
} from '../../model/openings.ts';
import {
    dragOpening,
    flipDoors,
    openingSegment,
    setOpeningSize,
    wallNear,
} from '../../model/openings.ts';
import type { Opening, Plan, Wall } from '../../model/plan.ts';
import { setRoomName } from '../../model/roomNames.ts';
import type { Room } from '../../model/rooms.ts';
import { roomAt } from '../../model/rooms.ts';
import type { MoveRefusal, Selected } from '../../model/selection.ts';
import {
    findAt,
    findInside,
    idsOf,
    isSame,
    moveSelected,
    onlyOpening,
    onlyWall,
    removeSelected,
    snapMove,
} from '../../model/selection.ts';
import type { Snap } from '../../model/snapping.ts';
import { segmentOf, sideways } from '../../model/wallSegments.ts';
import { lostText, OPENING_REACH_PIXELS, refusedText } from './openingTexts.ts';
import type { PlanPointer, Tool, ToolContext, ToolHint } from './tool.ts';
import { SNAP_PIXELS } from './wallTool.ts';

/** A press that moves less than this is a click. */
const DRAG_PIXELS = 4;

const NUDGE = 10;
const LARGE_NUDGE = 100;

const ARROWS: Record<string, Point> = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
};

export type SelectTool = Tool & {
    selection: ComputedRef<readonly Selected[]>;
    /** What the pointer is over. */
    hovered: ComputedRef<Selected | undefined>;
    /** The rectangle being dragged, in millimetres. */
    box: ComputedRef<Bounds | undefined>;
    snapped: Readonly<{ value: Snap | undefined }>;
    /** The selected walls. */
    walls: ComputedRef<Wall[]>;
    /** The selected doors and windows. */
    openings: ComputedRef<Opening[]>;
    /** The centre line of the wall, when only one is selected. */
    segment: ComputedRef<Segment | undefined>;
    /** The end that moves when the user types another length. */
    movingEnd: ComputedRef<WallEnd>;
    flipEnd: () => void;
    /** A length field has the focus, so the moving end is marked. */
    marksEnd: { value: boolean };
    /** Where on the plan the length is being typed. */
    typingAt: Readonly<{ value: Point | undefined }>;
    /** The room whose name is being typed. */
    namedRoom: ComputedRef<Room | undefined>;
    /** For a length and for a name. */
    stopTyping: () => void;
    setRoomName: (text: string) => boolean;
    /** These return false and say why when the text cannot be used. */
    setLength: (text: string) => boolean;
    setThickness: (text: string) => boolean;
    setHeight: (text: string) => boolean;
    /** The same for the selected doors and windows. */
    setOpening: (size: keyof OpeningSize, text: string) => boolean;
    flipDoors: (what: 'hinge' | 'swing') => void;
    remove: () => void;
};

/** What the pointer is doing since it was pressed. */
type Press = {
    at: PlanPointer;
    hit?: Selected;
    /** The selection before the press. */
    before: readonly Selected[];
    /** Set once it is a drag of the selection. */
    drag?: {
        base: HomeDocuments;
        /** Joining walls on the way can remove some of it for a moment. */
        selection: readonly Selected[];
        group: symbol;
    };
    isBox?: boolean;
};

/**
 * Selects, moves and removes what is on the plan. What can be selected and how
 * it moves is in `model/selection.ts`.
 */
export function createSelectTool({ store, view }: ToolContext): SelectTool {
    const { selection } = store;
    const pointer = shallowRef<PlanPointer>();
    const press = shallowRef<Press>();
    const problem = shallowRef<string>();
    const snapped = shallowRef<Snap>();
    const marksEnd = shallowRef(false);
    const typingAt = shallowRef<Point>();
    /** Rooms have no id, so this is a point inside it. */
    const namingAt = shallowRef<Point>();
    const flipped = shallowRef<string>();

    /** Nudges that follow each other all start from the same plan. */
    let nudges:
        | {
              base: HomeDocuments;
              selection: readonly Selected[];
              by: Point;
              result: HomeDocuments['plan'];
              group: symbol;
          }
        | undefined;

    const documents = (): HomeDocuments => ({
        plan: store.plan.value,
        items: store.items.value,
    });

    const hovered = computed(() => {
        if (press.value?.drag) {
            return press.value.hit;
        }

        return pointer.value && !pointer.value.label && !press.value
            ? findAt(documents(), pointer.value.plan, 1 / view.value.scale)
            : undefined;
    });

    const box = computed(() =>
        press.value?.isBox && pointer.value
            ? boundsOf([press.value.at.plan, pointer.value.plan])
            : undefined,
    );

    const walls = computed(() => {
        const ids = idsOf(selection.value, 'wall');

        return store.plan.value.walls.filter(({ id }) => ids.has(id));
    });

    const openings = computed(() => {
        const ids = idsOf(selection.value, 'opening');

        return store.plan.value.openings.filter(({ id }) => ids.has(id));
    });

    const namedRoom = computed(
        () => namingAt.value && roomAt(store.plan.value, namingAt.value),
    );

    const singleWall = computed(() =>
        walls.value.length === 1 ? walls.value[0].id : undefined,
    );

    const segment = computed(() =>
        singleWall.value
            ? segmentOf(store.plan.value, singleWall.value)
            : undefined,
    );

    /** The right end, or the lower one of a wall that goes up and down. */
    const movingEnd = computed((): WallEnd => {
        if (!segment.value) {
            return 'end';
        }

        const { x, y } = subtract(segment.value.end, segment.value.start);
        const usual = (Math.abs(x) >= Math.abs(y) ? x : y) > 0;

        return usual === (flipped.value !== singleWall.value) ? 'end' : 'start';
    });

    const hint = computed((): ToolHint => {
        if (problem.value) {
            return { text: problem.value, isProblem: true };
        }

        if (press.value?.drag) {
            return { text: t('editor.select_dragging') };
        }

        if (typingAt.value) {
            return { text: t('editor.select_typing') };
        }

        if (namedRoom.value) {
            return { text: t('editor.room_naming') };
        }

        if (selection.value.length === 0) {
            return {
                text:
                    store.plan.value.walls.length === 0
                        ? t('editor.select_empty')
                        : t('editor.select_start'),
            };
        }

        return {
            text: onlyWall(selection.value)
                ? t('editor.select_wall')
                : onlyOpening(selection.value)
                  ? t('editor.select_opening')
                  : t('editor.select_some'),
        };
    });

    const refuse = (refused: EditRefusal) => {
        problem.value = t(`editor.wall_${refused}`);

        return false;
    };

    const refuseOpening = (refused: OpeningRefusal) => {
        problem.value = refusedText(refused);

        return false;
    };

    const refuseMove = (refusal: MoveRefusal) =>
        'refused' in refusal
            ? refuse(refusal.refused)
            : refuseOpening(refusal.openingRefused);

    /** Say which doors and windows had to go, as long as they are gone. */
    const tellLost = (before: Plan, { plan = before }: { plan?: Plan }) => {
        problem.value = lostText(before, plan);
    };

    const apply = (edit: WallEdit): boolean => {
        if ('refused' in edit) {
            return refuse(edit.refused);
        }

        tellLost(store.plan.value, edit);
        store.run(() => edit);

        return true;
    };

    const applyToOpenings = (edit: OpeningEdit): boolean => {
        if ('refused' in edit) {
            return refuseOpening(edit.refused);
        }

        problem.value = undefined;
        store.run(() => edit);

        return true;
    };

    /** A door or window follows the pointer along its wall or to another. */
    const dragAlongWalls = (
        openingId: string,
        base: Plan,
        by: Point,
        at: PlanPointer,
        group: symbol,
    ) => {
        const pixel = 1 / view.value.scale;
        const now = store.plan.value.openings.find(
            ({ id }) => id === openingId,
        );
        const wallId =
            now &&
            wallNear(base, at.plan, OPENING_REACH_PIXELS * pixel, {
                wallId: now.wallId,
                margin: SNAP_PIXELS * pixel,
            });

        if (!wallId) {
            return;
        }

        const moved = dragOpening(
            base,
            openingId,
            wallId,
            { pointer: at.plan, by },
            at.alt ? undefined : SNAP_PIXELS * pixel,
        );

        if ('refused' in moved) {
            snapped.value = undefined;
            refuseOpening(moved.refused);

            return;
        }

        problem.value = moved.limit && refusedText(moved.limit);
        snapped.value = moved.isMiddle
            ? {
                  point: centreOf(moved.plan, moved.opening),
                  kind: 'middle',
                  guides: [],
              }
            : undefined;
        store.run(() => ({ plan: moved.plan }), group);
    };

    const drag = (at: PlanPointer) => {
        const { at: grabbed, drag: current } = press.value!;
        const { base, selection: dragged, group } = current!;
        const by = subtract(at.plan, grabbed.plan);
        const openingId = onlyOpening(dragged);

        if (openingId) {
            dragAlongWalls(openingId, base.plan, by, at, group);

            return;
        }

        const move = at.alt
            ? { by: roundPoint(by), snap: undefined }
            : snapMove({
                  plan: base.plan,
                  selection: dragged,
                  grabbed: grabbed.plan,
                  by,
                  tolerance: SNAP_PIXELS / view.value.scale,
              });
        const moved = moveSelected(base, dragged, move.by);

        if ('refused' in moved || 'openingRefused' in moved) {
            // The plan stays at the last place that was possible.
            snapped.value = undefined;
            refuseMove(moved);

            return;
        }

        tellLost(base.plan, moved);
        snapped.value = move.snap;
        store.run(() => moved, group);
    };

    const follow = (at: PlanPointer) => {
        pointer.value = at;

        const pressed = press.value;

        if (!pressed) {
            return;
        }

        if (
            !pressed.drag &&
            !pressed.isBox &&
            distance(at.screen, pressed.at.screen) >= DRAG_PIXELS
        ) {
            press.value = pressed.hit
                ? {
                      ...pressed,
                      drag: {
                          base: documents(),
                          selection: selection.value,
                          group: Symbol('drag'),
                      },
                  }
                : { ...pressed, isBox: true };
        }

        if (press.value?.drag) {
            drag(at);
        } else if (box.value) {
            const inside = findInside(documents(), box.value);

            store.select(
                pressed.at.shift ? union(pressed.before, inside) : inside,
            );
        }
    };

    /** Take back what the pointer is doing. */
    const cancel = () => {
        if (press.value?.drag) {
            store.cancel(press.value.drag.group);
        } else if (press.value?.isBox) {
            store.select(press.value.before);
        }

        press.value = undefined;
        snapped.value = undefined;
        problem.value = undefined;
    };

    const nudge = (arrow: Point, { shiftKey, repeat }: KeyboardEvent) => {
        const { plan } = store;
        const wall = onlyWall(selection.value);
        const line = wall && segmentOf(plan.value, wall);
        const opening =
            onlyOpening(selection.value) &&
            segmentOf(plan.value, openings.value[0].wallId);
        const step = shiftKey ? LARGE_NUDGE : NUDGE;
        let by = scale(arrow, step);

        // A wall moves across its line, a door or window along it.
        const way = line
            ? sideways(line)
            : opening && direction(opening.start, opening.end);

        if (way) {
            const towards = dot(arrow, way);

            if (Math.abs(towards) < 0.01) {
                problem.value = line
                    ? t('editor.select_sideways')
                    : t('editor.select_along');

                return;
            }

            by = scale(way, Math.sign(towards) * step);
        }

        // Starting each time from the plan as it was keeps a corner that
        // passes over a wall from taking that wall along.
        const continues =
            nudges?.result === plan.value &&
            nudges.selection.length === selection.value.length &&
            union(nudges.selection, selection.value).length ===
                selection.value.length;
        const { base, by: before } =
            continues && nudges
                ? nudges
                : { base: documents(), by: { x: 0, y: 0 } };
        const total = { x: before.x + by.x, y: before.y + by.y };
        const moved = moveSelected(base, selection.value, total);

        if ('refused' in moved || 'openingRefused' in moved) {
            refuseMove(moved);

            return;
        }

        // A key that is held down is one step, like a drag.
        const group =
            repeat && continues && nudges ? nudges.group : Symbol('nudge');

        tellLost(base.plan, moved);
        store.run(() => moved, group);
        nudges = {
            base,
            selection: selection.value,
            by: total,
            result: plan.value,
            group,
        };
    };

    const remove = () => {
        if (selection.value.every(({ kind }) => kind === 'corner')) {
            problem.value = t('editor.select_only_corners');

            return;
        }

        problem.value = undefined;
        store.run((current) => removeSelected(current, selection.value));
    };

    const setSize = (size: Partial<Pick<Wall, 'thickness' | 'height'>>) =>
        apply(
            setWallSize(
                store.plan.value,
                new Set(walls.value.map(({ id }) => id)),
                size,
            ),
        );

    const notALength = (text: string) => {
        problem.value = text;

        return false;
    };

    const stopTyping = () => {
        typingAt.value = undefined;
        namingAt.value = undefined;
    };

    return {
        selection,
        namedRoom,
        stopTyping,
        hovered,
        box,
        snapped,
        walls,
        openings,
        segment,
        movingEnd,
        marksEnd,
        typingAt,
        hint,
        remove,
        cursor: computed(() => {
            const target = hovered.value;

            if (target?.kind !== 'wall') {
                return target ? 'move' : 'default';
            }

            const line = segmentOf(store.plan.value, target.id);

            // Together with other things a wall moves freely.
            return !line ||
                (selection.value.length > 1 &&
                    selection.value.some((one) => isSame(one, target)))
                ? 'move'
                : resizeCursor(sideways(line));
        }),
        flipEnd() {
            flipped.value =
                flipped.value === singleWall.value
                    ? undefined
                    : singleWall.value;
        },
        setRoomName(text) {
            const room = namedRoom.value;

            if (room) {
                store.run(({ plan }) => ({
                    plan: setRoomName(plan, room, text),
                }));
            }

            return true;
        },
        setLength(text) {
            const length = parseLength(text);

            if (!length) {
                return notALength(t('editor.wall_not_a_length'));
            }

            return (
                !singleWall.value ||
                apply(
                    setWallLength(
                        store.plan.value,
                        singleWall.value,
                        length,
                        movingEnd.value,
                    ),
                )
            );
        },
        setThickness(text) {
            const thickness = parseThickness(text);

            return thickness
                ? setSize({ thickness })
                : notALength(t('editor.wall_not_a_thickness'));
        },
        setHeight(text) {
            const height = parseLength(text);

            return height
                ? setSize({ height })
                : notALength(t('editor.wall_not_a_length'));
        },
        setOpening(size, text) {
            const value = parseOpeningSize(text);

            return value === undefined
                ? notALength(t('editor.opening_not_a_length'))
                : applyToOpenings(
                      setOpeningSize(
                          store.plan.value,
                          new Set(openings.value.map(({ id }) => id)),
                          { [size]: value },
                      ),
                  );
        },
        flipDoors(what) {
            applyToOpenings({
                plan: flipDoors(
                    store.plan.value,
                    new Set(openings.value.map(({ id }) => id)),
                    what,
                ),
            });
        },
        pointerDown(at) {
            pointer.value = at;
            problem.value = undefined;
            stopTyping();

            const before = selection.value;
            const hit = at.label
                ? undefined
                : findAt(documents(), at.plan, 1 / view.value.scale);

            press.value = { at, hit, before };

            // What is pressed is selected at once, so that it can be dragged.
            if (hit && !before.some((one) => isSame(one, hit))) {
                store.select(at.shift ? [...before, hit] : [hit]);
            }
        },
        pointerMove: follow,
        pointerUp(at) {
            follow(at);

            const pressed = press.value;

            press.value = undefined;
            snapped.value = undefined;

            if (!pressed || pressed.drag || pressed.isBox) {
                return;
            }

            const { hit, before } = pressed;
            const { label, shift } = pressed.at;

            if (label?.of === 'wall') {
                store.select([{ kind: 'wall', id: label.wallId }]);
                typingAt.value = label.centre;
            } else if (label) {
                store.select([]);
                namingAt.value = label.centre;
            } else if (!hit) {
                store.select(shift ? before : []);
            } else if (!shift) {
                store.select([hit]);
            } else if (before.some((one) => isSame(one, hit))) {
                store.select(before.filter((one) => !isSame(one, hit)));
            }
        },
        pointerLeave() {
            if (!press.value) {
                pointer.value = undefined;
            }
        },
        keyDown(event) {
            const { key } = event;

            if (press.value?.drag || press.value?.isBox) {
                if (key === 'Escape') {
                    cancel();
                }

                // Nothing else may change the plan in the middle of a drag.
                return true;
            }

            if (selection.value.length === 0) {
                return false;
            }

            if (key === 'Escape') {
                problem.value = undefined;
                store.select([]);

                return true;
            }

            if (key === 'Delete' || key === 'Backspace') {
                remove();

                return true;
            }

            if (key in ARROWS && !event.altKey) {
                nudge(ARROWS[key], event);

                return true;
            }

            return false;
        },
        undo() {
            problem.value = undefined;

            if (!press.value?.drag) {
                return false;
            }

            cancel();

            return true;
        },
        redo() {
            problem.value = undefined;

            return press.value?.drag !== undefined;
        },
    };
}

function union(a: readonly Selected[], b: readonly Selected[]): Selected[] {
    return [...a, ...b.filter((one) => !a.some((other) => isSame(one, other)))];
}

function centreOf(plan: Plan, opening: Opening): Point {
    const segment = openingSegment(plan, opening);

    return segment ? middle(segment.start, segment.end) : { x: 0, y: 0 };
}

function resizeCursor({ x, y }: Point): string {
    const slope = Math.abs(x) - Math.abs(y);

    if (Math.abs(slope) > 0.4) {
        return slope > 0 ? 'ew-resize' : 'ns-resize';
    }

    return x * y > 0 ? 'nwse-resize' : 'nesw-resize';
}
