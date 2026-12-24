import type { ComputedRef } from 'vue';
import { computed, shallowRef } from 'vue';
import { t } from '../../../lib/i18n.ts';
import { formatCentimetres, formatDegrees } from '../../format.ts';
import type { HomeDocuments } from '../../model/documents.ts';
import type { ItemEdit, ItemRefusal } from '../../model/editItems.ts';
import { placeItem, removeItems, resizeItems } from '../../model/editItems.ts';
import type { EditRefusal, WallEdit, WallEnd } from '../../model/editWalls.ts';
import { setWallLength, setWallSize } from '../../model/editWalls.ts';
import { angleBetween, isFlat, turnHandle } from '../../model/footprint.ts';
import type { Bounds, Point, Segment } from '../../model/geometry.ts';
import {
    add,
    boundsOf,
    direction,
    distance,
    dot,
    middle,
    roundPoint,
    roundTo,
    scale,
    subtract,
} from '../../model/geometry.ts';
import type { Item, Placement } from '../../model/items.ts';
import type { LightSettings } from '../../model/lamps.ts';
import { lampsOnly, setLight } from '../../model/lamps.ts';
import type { MeasurementEnd } from '../../model/measurements.ts';
import {
    measurementsOf,
    moveMeasurementEnd,
} from '../../model/measurements.ts';
import { snapMeasure } from '../../model/measureSnap.ts';
import type { ItemAxis } from '../../model/itemSize.ts';
import { isSameSize, resized, sizedModelOf } from '../../model/itemSize.ts';
import type { LibraryModel } from '../../model/library.ts';
import {
    parseCentimetres,
    parseDegrees,
    parseLength,
    parseOpeningSize,
    parsePosition,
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
import type { OutlinedModels } from '../../model/outline.ts';
import type { Measurement, Opening, Plan, Wall } from '../../model/plan.ts';
import type { Product } from '../../model/product.ts';
import {
    changeModel,
    showCustomModel,
    hasOwnSize,
    itemNameOf,
    productOf,
    resetSizes,
} from '../../model/productItem.ts';
import type { ItemSide } from '../../model/resizeSide.ts';
import {
    axisOf,
    ITEM_SIDES,
    outwards,
    sideHandle,
    withSideMoved,
} from '../../model/resizeSide.ts';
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
    onlyItem,
    onlyMeasurement,
    onlyOpening,
    onlyWall,
    removeSelected,
    roomSelection,
    snapMove,
} from '../../model/selection.ts';
import type { SnappedItem } from '../../model/snapItem.ts';
import { snapItem } from '../../model/snapItem.ts';
import type { Snap } from '../../model/snapping.ts';
import { snapSide } from '../../model/snapSide.ts';
import { segmentOf, sideways } from '../../model/wallSegments.ts';
import type { CustomModels } from '../../store/customModels.ts';
import type { HeldSize } from './itemTexts.ts';
import { heldSizeText, itemRefusedText } from './itemTexts.ts';
import { lostText, OPENING_REACH_PIXELS, refusedText } from './openingTexts.ts';
import type { PlanPointer, Tool, ToolContext, ToolHint } from './tool.ts';
import { SNAP_PIXELS } from './wallTool.ts';

/** A press that moves less than this is a click. */
export const DRAG_PIXELS = 4;

/** From the back of an item to the handle that turns it. */
const HANDLE_AWAY_PIXELS = 26;
const HANDLE_PIXELS = 11;
/** Smaller, to stay clear of each other and of the handle that turns. */
const SIDE_HANDLE_PIXELS = 9;
/** On a small item the handles stand off, so that it can still be dragged. */
const SIDE_HANDLE_LEAST_PIXELS = 18;
export const TURN_STEP = 15;
/** Around the ends of a selected measurement. */
const END_PIXELS = 9;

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
    /** The selected items. */
    items: ComputedRef<Item[]>;
    /** The selected measurements. Both ends of a single one can be dragged. */
    measurements: ComputedRef<Measurement[]>;
    hoveredMeasurement: ComputedRef<Measurement | undefined>;
    nameOf: (item: Item) => string;
    /** The shapes of the items. */
    models: OutlinedModels;
    /** Where the handle is that turns the item, when only one is selected. */
    turnHandle: ComputedRef<Point | undefined>;
    /** The rotation as text while the handle is dragged. */
    turning: ComputedRef<string | undefined>;
    /** The handles that move a side of the item, when only one is selected. */
    sideHandles: ComputedRef<{ side: ItemSide; at: Point }[]>;
    /** The side that is dragged and the new size as text. */
    resizing: ComputedRef<{ side: ItemSide; text: string } | undefined>;
    /** Type a size for all selected items, each within its own limits. */
    setItemSize: (axis: ItemAxis, text: string) => boolean;
    /** Whether the selected items keep their proportions. */
    keepsProportions: ComputedRef<boolean | 'indeterminate'>;
    keepProportions: (keeps: boolean) => void;
    /** All selected items have the size of their product or their model. */
    hasOwnSize: ComputedRef<boolean>;
    resetSize: () => void;
    /** Give the selected item another model at the same size. */
    changeModel: (modelId: string) => void;
    /** Let the selected item show the custom model of its product. */
    showCustomModel: () => void;
    customModels: CustomModels;
    /** The selected lamps, when nothing but lamps is selected. */
    lamps: ComputedRef<Item[]>;
    /** Changes of one drag have the same `group`. */
    setLight: (change: Partial<LightSettings>, group?: symbol) => void;
    /** What the user can choose from, in the order of the library. */
    choices: readonly LibraryModel[];
    /** The product of an item, unless it was deleted. */
    productOf: (item: Item) => Product | undefined;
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
    /** Where on the plan the name is being typed. */
    namingAt: Readonly<{ value: Point | undefined }>;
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
    /** Type where the selected item is, or its rotation. */
    setPlacement: (field: keyof Placement, text: string) => boolean;
    /** Turn the selected items by 90 degrees. */
    turn: () => void;
    duplicate: () => void;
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
        /** Where an item went last. */
        snapped?: SnappedItem;
    };
    /** Set when the handle of an item was pressed. */
    turn?: { item: Item; base: Item[]; group: symbol; isMoving: boolean };
    /** Set when the handle on a side of an item was pressed. */
    resize?: {
        item: Item;
        side: ItemSide;
        base: HomeDocuments;
        group: symbol;
        isMoving: boolean;
    };
    /** Set when an end of a measurement was pressed. */
    stretch?: {
        measurement: Measurement;
        end: MeasurementEnd;
        base: Plan;
        group: symbol;
        isMoving: boolean;
    };
    isBox?: boolean;
};

/**
 * Selects, moves and removes what is on the plan. What can be selected and how
 * it moves is in `model/selection.ts`.
 */
export function createSelectTool({
    store,
    view,
    library,
    customModels,
}: ToolContext): SelectTool {
    const { selection, itemActions } = store;
    const pointer = shallowRef<PlanPointer>();
    const press = shallowRef<Press>();
    const problem = shallowRef<string>();
    const snapped = shallowRef<Snap>();
    const marksEnd = shallowRef(false);
    const typingAt = shallowRef<Point>();
    /** Rooms have no id, so this is a point inside it. */
    const namingAt = shallowRef<Point>();
    const flipped = shallowRef<string>();

    /** Where the middle of a resized item is before rounding. */
    const exactCentres = new WeakMap<Item, Point>();

    /** Nudges that follow each other all start from the same plan. */
    let nudges:
        | {
              base: HomeDocuments;
              selection: readonly Selected[];
              by: Point;
              result: HomeDocuments;
              group: symbol;
          }
        | undefined;

    const documents = (): HomeDocuments => ({
        plan: store.plan.value,
        items: store.items.value,
    });

    const { byId: products } = store.products;

    const nameOf = (item: Item) => itemNameOf(item, library, products.value);

    const items = computed(() => {
        const ids = idsOf(selection.value, 'item');

        return store.items.value.filter(({ id }) => ids.has(id));
    });

    const measurements = computed(() => {
        const ids = idsOf(selection.value, 'measurement');

        return measurementsOf(store.plan.value).filter(({ id }) => ids.has(id));
    });

    /** The end of the selected measurement under the pointer. */
    const endAt = (at: PlanPointer): MeasurementEnd | undefined => {
        const [one] = measurements.value;

        if (!onlyMeasurement(selection.value) || !one) {
            return undefined;
        }

        // A short one leaves its middle third free, so that it can be moved.
        const reach = Math.min(
            END_PIXELS / view.value.scale,
            distance(one.start, one.end) / 3,
        );

        return (['start', 'end'] as const).find(
            (end) => distance(one[end], at.plan) <= reach,
        );
    };

    /** Millimetres from the middle of an item to the handles of its sides. */
    const leastAway = () => SIDE_HANDLE_LEAST_PIXELS / view.value.scale;

    const handle = computed(() =>
        onlyItem(selection.value) && items.value[0]
            ? turnHandle(
                  items.value[0],
                  HANDLE_AWAY_PIXELS / view.value.scale +
                      Math.max(0, leastAway() - items.value[0].depth / 2),
              )
            : undefined,
    );

    const sideHandles = computed(() => {
        const [item] = items.value;

        return onlyItem(selection.value) && item
            ? ITEM_SIDES.map((side) => ({
                  side,
                  at: sideHandle(item, side, leastAway()),
              }))
            : [];
    });

    const sideAt = (at: PlanPointer): ItemSide | undefined =>
        isOnHandle(at)
            ? undefined
            : sideHandles.value.find(
                  (one) =>
                      distance(one.at, at.plan) * view.value.scale <=
                      SIDE_HANDLE_PIXELS,
              )?.side;

    const isOnHandle = (at: PlanPointer) =>
        handle.value !== undefined &&
        distance(handle.value, at.plan) * view.value.scale <= HANDLE_PIXELS;

    const hitAt = (at: PlanPointer): Selected | undefined => {
        if (at.label?.of === 'measurement') {
            return { kind: 'measurement', id: at.label.id };
        }

        const hit = findAt(documents(), at.plan, 1 / view.value.scale, library);

        if (!at.label) {
            return hit;
        }

        // A label finds a free place, or lies on a rug. Only when there is no
        // such place is it on another item, and then the item comes first.
        const item =
            hit?.kind === 'item' &&
            store.items.value.find(({ id }) => id === hit.id);

        return item && !isFlat(item) ? hit : undefined;
    };

    const hovered = computed(() => {
        if (press.value?.drag) {
            return press.value.hit;
        }

        return pointer.value &&
            !press.value &&
            !isOnHandle(pointer.value) &&
            !sideAt(pointer.value) &&
            !endAt(pointer.value)
            ? hitAt(pointer.value)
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

    const hoveredMeasurement = computed(() =>
        hovered.value?.kind === 'measurement'
            ? measurementsOf(store.plan.value).find(
                  ({ id }) => id === hovered.value?.id,
              )
            : undefined,
    );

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

        if (press.value?.turn) {
            return { text: t('editor.item_turning') };
        }

        if (press.value?.stretch) {
            return { text: t('editor.measure_end') };
        }

        if (press.value?.drag || press.value?.resize) {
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
                    store.plan.value.walls.length === 0 &&
                    store.items.value.length === 0 &&
                    measurementsOf(store.plan.value).length === 0
                        ? t('editor.select_empty')
                        : t('editor.select_start'),
            };
        }

        const [{ kind }] = selection.value;

        if (kind === 'room' || kind === 'face') {
            return { text: t(`editor.select_${kind}`) };
        }

        return {
            text: onlyWall(selection.value)
                ? t('editor.select_wall')
                : onlyOpening(selection.value)
                  ? t('editor.select_opening')
                  : onlyItem(selection.value)
                    ? t('editor.select_item')
                    : onlyMeasurement(selection.value)
                      ? t('editor.select_measurement')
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

    /** Say why an item was not changed. Returns whether it was. */
    const tellItems = (refused: ItemRefusal | undefined): boolean => {
        problem.value = refused && itemRefusedText(refused);

        return !refused;
    };

    const applyToItems = (edit: ItemEdit, group?: symbol): boolean => {
        if ('refused' in edit) {
            return tellItems(edit.refused);
        }

        store.run(() => edit, group);

        return tellItems(undefined);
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

    /** An item can also turn while it is dragged, when it snaps. */
    const dragItem = (
        id: string,
        current: NonNullable<Press['drag']>,
        by: Point,
        alt: boolean,
    ) => {
        const { base, group } = current;
        const item = base.items.find((one) => one.id === id)!;
        const wanted = { ...item, ...add(item, by) };
        const place: SnappedItem = alt
            ? wanted
            : snapItem({
                  item: wanted,
                  from: item,
                  before: current.snapped,
                  others: {
                      ...base,
                      items: removeItems(base.items, new Set([id])),
                  },
                  models: library,
                  tolerance: SNAP_PIXELS / view.value.scale,
              });
        const { x, y, rotation } = place;
        const moved = placeItem(base.items, id, { x, y, rotation });

        current.snapped = alt ? undefined : place;
        snapped.value = alt ? undefined : place.snap;
        applyToItems(moved, group);
    };

    const turnTo = (at: PlanPointer) => {
        const { at: grabbed, turn } = press.value!;
        const { item, base, group } = turn!;
        const rotation =
            item.rotation + angleBetween(item, grabbed.plan, at.plan);
        const turned = placeItem(base, item.id, {
            rotation: at.alt ? rotation : roundTo(rotation, TURN_STEP),
        });

        applyToItems(turned, group);
    };

    const keepsProportions = ({ id, libraryModelId }: Item): boolean =>
        itemActions.keptProportions.value.get(id) ??
        library.get(libraryModelId)?.keepsProportions ??
        false;

    /** What stopped a size, to tell the user. */
    const heldBy = (
        item: Item,
        axis: ItemAxis,
        range: HeldSize['range'],
    ): HeldSize => ({
        name: nameOf(item),
        range,
        limits: sizedModelOf(item, library).limits[axis],
    });

    /** Move one side of an item. The opposite side stays where it is. */
    const resizeTo = (at: PlanPointer) => {
        const { at: grabbed, resize } = press.value!;
        const { item, side, base, group } = resize!;
        const axis = axisOf(side);
        const by = dot(subtract(at.plan, grabbed.plan), outwards(item, side));
        const centre = exactCentres.get(item);
        const length = Math.max(1, item[axis] + by);
        const wanted: ReturnType<typeof snapSide> = at.alt
            ? { length }
            : snapSide({
                  item: withSideMoved(item, side, { [axis]: length }, centre),
                  side,
                  others: {
                      ...base,
                      items: removeItems(base.items, new Set([item.id])),
                  },
                  tolerance: SNAP_PIXELS / view.value.scale,
              });
        const { size, range, isHeld } = resized(
            item,
            axis,
            wanted.length,
            sizedModelOf(item, library),
            keepsProportions(item),
        );
        const moved = withSideMoved(item, side, size, centre);

        snapped.value = isHeld ? undefined : wanted.snap;

        if (
            !applyToItems(
                isSameSize(item, size)
                    ? { items: base.items }
                    : resizeItems(base.items, new Map([[item.id, moved]])),
                group,
            )
        ) {
            snapped.value = undefined;

            return;
        }

        const now = store.items.value.find(({ id }) => id === item.id);

        if (now && now !== item) {
            exactCentres.set(now, { x: moved.x, y: moved.y });
        }

        if (isHeld) {
            problem.value = heldSizeText(axis, [heldBy(item, axis, range)]);
        }
    };

    /** Move one end of a measurement, with the same snapping as a new one. */
    const stretchTo = (at: PlanPointer) => {
        const { at: grabbed, stretch } = press.value!;
        const { measurement, end, base, group } = stretch!;
        const found = snapMeasure({
            pointer: add(measurement[end], subtract(at.plan, grabbed.plan)),
            from: measurement[end === 'start' ? 'end' : 'start'],
            plan: base,
            items: store.items.value,
            models: library,
            tolerance: SNAP_PIXELS / view.value.scale,
            isStraight: at.shift,
            isFree: at.alt,
        });
        const moved = moveMeasurementEnd(
            base,
            measurement.id,
            end,
            found.point,
        );

        if ('refused' in moved) {
            snapped.value = undefined;
            refuse(moved.refused);

            return;
        }

        problem.value = undefined;
        snapped.value = found;
        store.run(() => moved, group);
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

        const itemId = onlyItem(dragged);

        if (itemId) {
            dragItem(itemId, current!, by, at.alt);

            return;
        }

        const move = at.alt
            ? { by: roundPoint(by), snap: undefined }
            : snapMove({
                  documents: base,
                  selection: dragged,
                  grabbed: grabbed.plan,
                  by,
                  models: library,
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

        if (pressed.turn) {
            const { turn } = pressed;

            // A click on the handle leaves an odd rotation as it is.
            turn.isMoving ||=
                distance(at.screen, pressed.at.screen) >= DRAG_PIXELS;

            if (turn.isMoving) {
                turnTo(at);
            }

            return;
        }

        if (pressed.resize) {
            const { resize } = pressed;

            resize.isMoving ||=
                distance(at.screen, pressed.at.screen) >= DRAG_PIXELS;

            if (resize.isMoving) {
                resizeTo(at);
            }

            return;
        }

        if (pressed.stretch) {
            const { stretch } = pressed;

            stretch.isMoving ||=
                distance(at.screen, pressed.at.screen) >= DRAG_PIXELS;

            if (stretch.isMoving) {
                stretchTo(at);
            }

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
            const inside = findInside(documents(), box.value, library);

            store.select(
                pressed.at.shift ? union(pressed.before, inside) : inside,
            );
        }
    };

    /** What the pointer is changing. */
    const changing = () =>
        press.value?.drag ??
        press.value?.turn ??
        press.value?.resize ??
        press.value?.stretch;

    /** Nothing else may change the home in the middle of these. */
    const isBusy = () => !!(changing() || press.value?.isBox);

    /** Take back what the pointer is doing. */
    const cancel = () => {
        const change = changing();

        if (change) {
            store.cancel(change.group);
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
            nudges?.result.plan === plan.value &&
            nudges.result.items === store.items.value &&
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
            result: documents(),
            group,
        };
    };

    const turn = () => {
        tellItems(itemActions.turn(90));
    };

    const duplicate = () => {
        tellItems(itemActions.duplicate());
    };

    /** A room or a wall face can be painted, and neither moved nor deleted. */
    const isSurface = () =>
        selection.value.some(({ kind }) => kind === 'room' || kind === 'face');

    const remove = () => {
        if (isSurface()) {
            problem.value = t('editor.select_only_surface');

            return;
        }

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
        namingAt,
        stopTyping,
        items,
        measurements,
        hoveredMeasurement,
        nameOf,
        models: library,
        sideHandles,
        resizing: computed(() => {
            const resize = press.value?.resize;
            const [item] = items.value;

            return resize?.isMoving && item
                ? {
                      side: resize.side,
                      text: formatCentimetres(item[axisOf(resize.side)]),
                  }
                : undefined;
        }),
        keepsProportions: computed(() => {
            const kept = new Set(items.value.map(keepsProportions));

            return kept.size > 1 ? 'indeterminate' : kept.has(true);
        }),
        keepProportions(keeps) {
            problem.value = undefined;
            itemActions.keepProportions(
                items.value.map(({ id }) => id),
                keeps,
            );
        },
        hasOwnSize: computed(() =>
            items.value.every((item) =>
                hasOwnSize(item, library, products.value),
            ),
        ),
        resetSize() {
            applyToItems({
                items: resetSizes(
                    store.items.value,
                    idsOf(selection.value, 'item'),
                    library,
                    products.value,
                ),
            });
        },
        lamps: computed(() => lampsOnly(items.value, library)),
        setLight(change, group) {
            store.run(
                (home) => ({
                    items: setLight(
                        home.items,
                        idsOf(selection.value, 'item'),
                        library,
                        change,
                    ),
                }),
                group,
            );
        },
        choices: [...library.values()],
        productOf: (item) => productOf(item, products.value),
        customModels,
        showCustomModel() {
            const [item] = items.value;

            if (item) {
                applyToItems({
                    items: showCustomModel(store.items.value, item.id),
                });
            }
        },
        changeModel(modelId) {
            const [item] = items.value;
            const model = library.get(modelId);

            if (item && model) {
                applyToItems({
                    items: changeModel(store.items.value, item.id, model),
                });
            }
        },
        setItemSize(axis, text) {
            const length = parseCentimetres(text);

            if (length === undefined) {
                return notALength(t('editor.item_not_a_size'));
            }

            const results = items.value.map((item) => ({
                item,
                ...resized(
                    item,
                    axis,
                    length,
                    sizedModelOf(item, library),
                    keepsProportions(item),
                ),
            }));

            applyToItems(
                resizeItems(
                    store.items.value,
                    new Map(results.map(({ item, size }) => [item.id, size])),
                ),
            );

            const held = results.filter(({ isHeld }) => isHeld);

            if (held.length > 0) {
                problem.value = heldSizeText(
                    axis,
                    held.map(({ item, range }) => heldBy(item, axis, range)),
                    results.length > 1,
                );
            }

            return true;
        },
        turnHandle: handle,
        turning: computed(() =>
            press.value?.turn && items.value[0]
                ? formatDegrees(items.value[0].rotation)
                : undefined,
        ),
        turn,
        duplicate,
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
            if (press.value?.turn) {
                return 'grabbing';
            }

            if (!press.value && pointer.value && isOnHandle(pointer.value)) {
                return 'grab';
            }

            const side =
                press.value?.resize?.side ??
                (!press.value && pointer.value && sideAt(pointer.value));

            if (side && items.value[0]) {
                return resizeCursor(outwards(items.value[0], side));
            }

            if (
                press.value?.stretch ||
                (!press.value && pointer.value && endAt(pointer.value))
            ) {
                return 'crosshair';
            }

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
        setPlacement(field, text) {
            const value =
                field === 'rotation' ? parseDegrees(text) : parsePosition(text);

            if (value === undefined) {
                return notALength(
                    field === 'rotation'
                        ? t('editor.item_not_an_angle')
                        : t('editor.item_not_a_position'),
                );
            }

            const id = onlyItem(selection.value);

            if (!id) {
                return true;
            }

            const placed = placeItem(store.items.value, id, { [field]: value });

            return applyToItems(placed);
        },
        pointerDown(at) {
            pointer.value = at;
            problem.value = undefined;
            stopTyping();

            if (isOnHandle(at)) {
                press.value = {
                    at,
                    before: selection.value,
                    turn: {
                        item: items.value[0],
                        base: store.items.value,
                        group: Symbol('turn'),
                        isMoving: false,
                    },
                };

                return;
            }

            const side = sideAt(at);

            if (side) {
                press.value = {
                    at,
                    before: selection.value,
                    resize: {
                        item: items.value[0],
                        side,
                        base: documents(),
                        group: Symbol('resize'),
                        isMoving: false,
                    },
                };

                return;
            }

            const before = selection.value;
            const end = endAt(at);

            if (end) {
                press.value = {
                    at,
                    before,
                    stretch: {
                        measurement: measurements.value[0],
                        end,
                        base: store.plan.value,
                        group: Symbol('stretch'),
                        isMoving: false,
                    },
                };

                return;
            }

            const hit = hitAt(at);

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

            if (
                !pressed ||
                pressed.drag ||
                pressed.turn ||
                pressed.resize ||
                pressed.stretch ||
                pressed.isBox
            ) {
                return;
            }

            const { hit, before } = pressed;
            const { shift } = pressed.at;
            const label = hit ? undefined : pressed.at.label;

            if (label?.of === 'wall') {
                store.select([{ kind: 'wall', id: label.wallId }]);
                typingAt.value = label.centre;
            } else if (label?.of === 'room') {
                store.select([]);
                namingAt.value = label.centre;
            } else if (!hit) {
                store.select(
                    shift
                        ? before
                        : roomSelection(store.plan.value, pressed.at.plan),
                );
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

            if (isBusy()) {
                if (key === 'Escape') {
                    cancel();
                }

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
                if (!isSurface()) {
                    nudge(ARROWS[key], event);
                }

                return true;
            }

            if (
                key.toLowerCase() === 'r' &&
                !event.altKey &&
                items.value.length > 0
            ) {
                if (!event.repeat) {
                    turn();
                }

                return true;
            }

            return false;
        },
        controlKeyDown(letter, { repeat, shiftKey }) {
            if (shiftKey || !['c', 'd', 'v'].includes(letter)) {
                return false;
            }

            if (isBusy()) {
                return true;
            }

            if (letter === 'c') {
                return itemActions.copy();
            }

            if (
                letter === 'd'
                    ? items.value.length === 0
                    : !itemActions.canPaste()
            ) {
                return false;
            }

            if (letter === 'd' && !repeat) {
                duplicate();
            } else if (!repeat) {
                tellItems(itemActions.paste());
            }

            return true;
        },
        undo() {
            problem.value = undefined;

            if (!changing()) {
                return false;
            }

            cancel();

            return true;
        },
        redo() {
            problem.value = undefined;

            return changing() !== undefined;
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
