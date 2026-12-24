import type { ComputedRef } from 'vue';
import { computed, shallowRef } from 'vue';
import { t } from '../../lib/i18n.ts';
import type { HomeDocuments } from '../model/documents.ts';
import type { ItemRefusal } from '../model/editItems.ts';
import { moveItems, placeItem, removeItems } from '../model/editItems.ts';
import { angleBetween } from '../model/footprint.ts';
import type { Point } from '../model/geometry.ts';
import { add, roundPoint, roundTo, subtract } from '../model/geometry.ts';
import { ceilingAt, highestCeiling } from '../model/itemHeight.ts';
import type { Item } from '../model/items.ts';
import type { Selected } from '../model/selection.ts';
import { idsOf, isSame } from '../model/selection.ts';
import type { LayeredModels, SnappedItem } from '../model/snapItem.ts';
import { snapItem } from '../model/snapItem.ts';
import type { HomeStore } from '../store/homeStore.ts';
import { itemRefusedText } from '../view2d/tools/itemTexts.ts';
import { DRAG_PIXELS, TURN_STEP } from '../view2d/tools/selectTool.ts';
import type { ToolHint } from '../view2d/tools/tool.ts';
import { SNAP_PIXELS } from '../view2d/tools/wallTool.ts';

/** What is under the pointer. */
export type ItemHit = {
    part: 'item' | 'ring';
    id: string;
    /** How high above the floor it is held, in millimetres. */
    level: number;
};

/** A place on the plan, with the size of a pixel there in millimetres. */
export type PlanPlace = { point: Point; pixel: number };

/** What the tool needs from the scene. Places are in the window, in pixels. */
export type ItemView = {
    /** Not what is hidden behind a wall. */
    pick: (x: number, y: number) => ItemHit | undefined;
    /** Where the pointer is at a height. Nothing towards the sky. */
    placeAt: (x: number, y: number, level: number) => PlanPlace | undefined;
    /** The room of a floor or the face of a wall, to paint it. */
    surfaceAt: (x: number, y: number) => Selected | undefined;
};

export type ViewPointer = {
    x: number;
    y: number;
    alt: boolean;
    shift: boolean;
};

export type ItemTool = {
    /** Returns true when it takes the pointer, so that the camera stays. */
    pointerDown: (at: ViewPointer) => boolean;
    pointerMove: (at: ViewPointer) => void;
    pointerUp: (at: ViewPointer) => void;
    pointerLeave: () => void;
    /** Alt was pressed or let go while the pointer stands still. */
    setAlt: (alt: boolean) => void;
    /** Take back what the pointer is doing. */
    cancel: () => void;
    /** An item is held, so nothing else may change the home. */
    isBusy: ComputedRef<boolean>;
    hovered: Readonly<{ value: ItemHit['part'] | undefined }>;
    hint: ComputedRef<ToolHint | undefined>;
    /** Keys for a view without the plan beside it. True when it used the key. */
    keyDown: (event: KeyboardEvent) => boolean;
    /** The item a model from the library becomes when it is let go here. */
    itemUnder: (
        carried: Item,
        at: Omit<ViewPointer, 'shift'>,
    ) => Item | undefined;
    /** The drag from the library is over, so the next one starts afresh. */
    endDrop: () => void;
};

type Press = {
    at: ViewPointer;
    hit?: ItemHit;
    /** The selection before the press. */
    before: readonly Selected[];
    drag?: {
        base: HomeDocuments;
        /** What moves, by the item that was grabbed. */
        item: Item;
        selection: readonly Selected[];
        from: Point;
        group: symbol;
        isMoving: boolean;
        /** Where the item went last. */
        snapped?: SnappedItem;
    };
};

/**
 * Selects, moves and turns items in the 3D view with the same commands as the
 * plan. A press beside every item belongs to the camera.
 */
export function createItemTool(
    store: Pick<
        HomeStore,
        | 'plan'
        | 'items'
        | 'selection'
        | 'select'
        | 'run'
        | 'cancel'
        | 'itemActions'
        | 'snaps'
    >,
    view: ItemView,
    models: LayeredModels,
): ItemTool {
    const press = shallowRef<Press>();
    const hovered = shallowRef<ItemHit['part']>();
    const problem = shallowRef<string>();
    let last: ViewPointer | undefined;
    /** Where a model from the library went last in this drag. */
    let lastDrop: { carried: Item; place: SnappedItem } | undefined;

    /** Without snapping it is as if Alt is always held. */
    const isFree = (alt: boolean) => alt || !store.snaps.value;

    const isBusy = computed(() => press.value?.drag !== undefined);

    /** Walls and corners cannot be changed here. */
    const selectedItems = computed(() =>
        store.selection.value.filter(({ kind }) => kind === 'item'),
    );

    const tell = (refused: ItemRefusal | undefined) => {
        problem.value = refused && itemRefusedText(refused);
    };

    const move = (at: ViewPointer) => {
        const { hit, drag } = press.value!;
        const place = view.placeAt(at.x, at.y, hit!.level);

        // Towards the sky it waits at the last place.
        if (!place) {
            return;
        }

        const { base, item, selection, from, group } = drag!;
        const ids = idsOf(selection, 'item');
        const isGroup = ids.size > 1;
        const change = () => {
            if (hit!.part === 'ring') {
                const rotation =
                    item.rotation + angleBetween(item, from, place.point);

                return placeItem(base.items, item.id, {
                    rotation: isFree(at.alt)
                        ? rotation
                        : roundTo(rotation, TURN_STEP),
                });
            }

            const wanted = {
                ...item,
                ...add(item, subtract(place.point, from)),
            };

            drag!.snapped = isFree(at.alt)
                ? undefined
                : snapItem({
                      item: wanted,
                      from: item,
                      before: drag!.snapped,
                      keepsRotation: isGroup,
                      others: { ...base, items: removeItems(base.items, ids) },
                      models,
                      tolerance: SNAP_PIXELS * place.pixel,
                  });

            const { x, y, rotation } = drag!.snapped ?? wanted;

            return isGroup
                ? moveItems(
                      base.items,
                      ids,
                      roundPoint(subtract({ x, y }, item)),
                  )
                : placeItem(base.items, item.id, { x, y, rotation });
        };
        const changed = change();

        if ('refused' in changed) {
            tell(changed.refused);

            return;
        }

        tell(undefined);
        store.run(() => changed, group);
    };

    const follow = (at: ViewPointer) => {
        const pressed = press.value;

        last = at;

        if (!pressed) {
            hovered.value = view.pick(at.x, at.y)?.part;

            return;
        }

        const { drag } = pressed;

        if (!drag) {
            return;
        }

        drag.isMoving ||= isFar(pressed.at, at);

        if (drag.isMoving) {
            move(at);
        }
    };

    return {
        isBusy,
        hovered,
        hint: computed(() => {
            if (problem.value) {
                return { text: problem.value, isProblem: true };
            }

            if (press.value?.drag) {
                return {
                    text:
                        press.value.hit!.part === 'ring'
                            ? t('editor.item_turning')
                            : t('editor.select_dragging'),
                };
            }

            const [first] = store.selection.value;

            if (first?.kind === 'room' || first?.kind === 'face') {
                return { text: t(`editor.view3d_${first.kind}`) };
            }

            return selectedItems.value.length === 0
                ? undefined
                : {
                      text:
                          selectedItems.value.length === 1
                              ? t('editor.view3d_item')
                              : t('editor.view3d_items'),
                  };
        }),
        pointerDown(at) {
            const hit = view.pick(at.x, at.y);
            const from = hit && view.placeAt(at.x, at.y, hit.level)?.point;
            const before = store.selection.value;

            last = at;
            problem.value = undefined;

            if (!hit || !from) {
                press.value = { at, before };

                return false;
            }

            const pressed: Selected = { kind: 'item', id: hit.id };

            // What is pressed is selected at once, so that it can be dragged.
            if (!before.some((one) => isSame(one, pressed))) {
                store.select(at.shift ? [...before, pressed] : [pressed]);
            }

            press.value = {
                at,
                hit,
                before,
                drag: {
                    base: {
                        plan: store.plan.value,
                        items: store.items.value,
                    },
                    item: store.items.value.find(({ id }) => id === hit.id)!,
                    selection: selectedItems.value,
                    from,
                    group: Symbol('drag'),
                    isMoving: false,
                },
            };

            return true;
        },
        pointerMove: follow,
        pointerUp(at) {
            follow(at);

            const pressed = press.value;

            press.value = undefined;

            if (!pressed || pressed.drag?.isMoving) {
                return;
            }

            const { hit, before } = pressed;
            const { shift } = pressed.at;

            if (!hit) {
                // A drag has turned the camera.
                if (!shift && !isFar(pressed.at, at)) {
                    const surface = view.surfaceAt(at.x, at.y);

                    store.select(surface ? [surface] : []);
                }
            } else if (hit.part === 'item') {
                const clicked: Selected = { kind: 'item', id: hit.id };

                if (!shift) {
                    store.select([clicked]);
                } else if (before.some((one) => isSame(one, clicked))) {
                    store.select(before.filter((one) => !isSame(one, clicked)));
                }
            }
        },
        pointerLeave() {
            if (!press.value) {
                hovered.value = undefined;
            }
        },
        setAlt(alt) {
            if (last && press.value) {
                follow({ ...last, alt });
            }
        },
        cancel() {
            if (press.value?.drag?.isMoving) {
                store.cancel(press.value.drag.group);
            }

            press.value = undefined;
            hovered.value = undefined;
            problem.value = undefined;
        },
        keyDown({ key, repeat, ctrlKey, metaKey, altKey, shiftKey }) {
            const letter = key.toLowerCase();
            const { itemActions } = store;

            if (altKey) {
                return false;
            }

            if (ctrlKey || metaKey) {
                if (shiftKey) {
                    return false;
                }

                if (letter === 'c') {
                    return itemActions.copy();
                }

                if (letter === 'd' && selectedItems.value.length > 0) {
                    if (!repeat) {
                        tell(itemActions.duplicate());
                    }

                    return true;
                }

                if (letter === 'v' && itemActions.canPaste()) {
                    if (!repeat) {
                        tell(itemActions.paste());
                    }

                    return true;
                }

                return false;
            }

            if (selectedItems.value.length === 0) {
                if (key !== 'Escape' || store.selection.value.length === 0) {
                    return false;
                }

                // A room or the face of a wall.
                store.select([]);
            } else if (key === 'Escape') {
                problem.value = undefined;
                store.select([]);
            } else if (key === 'Delete' || key === 'Backspace') {
                const ids = idsOf(selectedItems.value, 'item');

                problem.value = undefined;
                store.run(({ items }) => ({ items: removeItems(items, ids) }));
            } else if (letter === 'r') {
                if (!repeat) {
                    tell(itemActions.turn(90));
                }
            } else {
                return false;
            }

            return true;
        },
        itemUnder(item, { x, y, alt }) {
            const plan = store.plan.value;
            // A lamp is held by its middle, below the ceiling.
            const heldAt = (ceiling: number) => ceiling - item.height / 2;
            const isLamp = item.mount === 'ceiling';
            const first = view.placeAt(
                x,
                y,
                isLamp ? heldAt(highestCeiling(plan)) : 0,
            );
            const place =
                first && isLamp
                    ? (view.placeAt(
                          x,
                          y,
                          heldAt(ceilingAt(plan, first.point)),
                      ) ?? first)
                    : first;

            if (!place) {
                return undefined;
            }

            const wanted = { ...item, ...place.point };

            if (isFree(alt)) {
                lastDrop = undefined;

                return { ...wanted, ...roundPoint(wanted) };
            }

            const snapped = snapItem({
                item: wanted,
                before: lastDrop?.carried === item ? lastDrop.place : undefined,
                others: { plan, items: store.items.value },
                models,
                tolerance: SNAP_PIXELS * place.pixel,
            });
            const { x: snappedX, y: snappedY, rotation } = snapped;

            lastDrop = { carried: item, place: snapped };

            return { ...wanted, x: snappedX, y: snappedY, rotation };
        },
        endDrop() {
            lastDrop = undefined;
        },
    };
}

function isFar(from: ViewPointer, to: ViewPointer): boolean {
    return Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_PIXELS;
}
