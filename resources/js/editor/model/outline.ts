import type { CustomOf } from './customModel.ts';
import { footprintOf, fromBelow, inItem, onPlan } from './footprint.ts';
import type { Point } from './geometry.ts';
import { closedLine, cross, cutAlong, subtract } from './geometry.ts';
import type { Item } from './items.ts';
import type { LibraryModel } from './library.ts';

/*
 * The real shape of an item, seen from above.
 *
 * `footprintOf` in `footprint.ts` is the box around it, which has the width and
 * the depth of the item. The box is for its size, its handles and snapping. For
 * everything that asks whether something is on, in or beside an item, the empty
 * corners of the box beside a round table count as free, so that is asked here.
 */

/**
 * The models by id, with the shape the library gives for each. Make the map with
 * `withCustomModels`, so that items with a custom model have the shape of that.
 * The plan also marks those that give light.
 */
export type OutlinedModels = ReadonlyMap<
    string,
    Partial<Pick<LibraryModel, 'outline' | 'light'>>
> & { customOf?: CustomOf };

/**
 * An oval is a line with this many corners, all on the real curve. It is a
 * multiple of 4, so that it reaches the full width and depth. On a table of
 * 1.6 m the sides are less than 1 mm inside the curve.
 */
const OVAL_CORNERS = 64;

const OVAL = ovalWith(OVAL_CORNERS);

type Shape = {
    outline: LibraryModel['outline'];
    points: readonly Point[];
    parts?: readonly (readonly Point[])[];
};

/** An item is never changed in place, so its shape is worked out once. */
const shapes = new WeakMap<Item, Shape>();

/** A model that is not in the library is a rectangle. */
function outlineIn(item: Item, models: OutlinedModels) {
    return (
        (models.customOf?.(item) ?? models.get(item.libraryModelId))?.outline ??
        'rectangle'
    );
}

export function isOval(item: Item, models: OutlinedModels): boolean {
    return outlineIn(item, models) === 'oval';
}

function ovalWith(corners: number): Point[] {
    return Array.from({ length: corners }, (_, index) => {
        const angle = (index / corners) * 2 * Math.PI;

        return { x: Math.cos(angle) / 2, y: Math.sin(angle) / 2 };
    });
}

/**
 * The outline around the middle of the item, not turned: `x` to its right and
 * `y` to its front, in millimetres. It runs clockwise as seen on the plan.
 */
export function ownOutline(item: Item, models: OutlinedModels): Point[] {
    const outline = outlineIn(item, models);
    const unit =
        outline === 'oval'
            ? OVAL
            : outline === 'rectangle'
              ? [
                    { x: -0.5, y: -0.5 },
                    { x: 0.5, y: -0.5 },
                    { x: 0.5, y: 0.5 },
                    { x: -0.5, y: 0.5 },
                ]
              : outline.map(([x, y]) => ({ x: x - 0.5, y: y - 0.5 }));

    return unit.map(({ x, y }) => ({ x: x * item.width, y: y * item.depth }));
}

/**
 * The outline on the plan, clockwise and not rounded. It can bend inwards, as
 * for a sofa with a chaise. Of a rectangle it is the same as `footprintOf`.
 */
export function outlineOf(
    item: Item,
    models: OutlinedModels,
): readonly Point[] {
    return shapeOf(item, models).points;
}

/** The outline in parts that bend inwards nowhere. Most items are one part. */
export function outlineParts(
    item: Item,
    models: OutlinedModels,
): readonly (readonly Point[])[] {
    const shape = shapeOf(item, models);

    shape.parts ??=
        typeof shape.outline === 'string'
            ? [shape.points]
            : withoutBends(shape.points);

    return shape.parts;
}

function shapeOf(item: Item, models: OutlinedModels): Shape {
    const outline = outlineIn(item, models);
    const known = shapes.get(item);

    if (known?.outline === outline) {
        return known;
    }

    const shape: Shape = {
        outline,
        points:
            outline === 'rectangle'
                ? footprintOf(item)
                : ownOutline(item, models).map((point) => onPlan(item, point)),
    };

    shapes.set(item, shape);

    return shape;
}

/** Cut through every corner that bends inwards, along one of its sides. */
function withoutBends(points: readonly Point[]): Point[][] {
    const sides = closedLine([...points]);
    const bend = sides.find(({ start, end }, index) => {
        const next = sides[(index + 1) % sides.length];

        return cross(subtract(end, start), subtract(next.end, next.start)) < -1;
    });

    return bend
        ? [bend, { start: bend.end, end: bend.start }]
              .map((line) => onlyCorners(cutAlong(points, line)))
              .flatMap(withoutBends)
        : [[...points]];
}

/** Without points on a straight line, also where it goes back over itself. */
function onlyCorners(points: readonly Point[]): Point[] {
    return points.filter((point, index) => {
        const before = points.at(index - 1)!;
        const after = points[(index + 1) % points.length];

        return (
            Math.abs(cross(subtract(point, before), subtract(after, point))) > 1
        );
    });
}

/** The oval with more corners, for measuring to the millimetre. */
export function fineOval(item: Item): Point[] {
    return ovalWith(OVAL_CORNERS * 4).map(({ x, y }) =>
        onPlan(item, { x: x * item.width, y: y * item.depth }),
    );
}

/** Whether a point is on an item, or within `reach` of the middle of a small one. */
export function isOnItem(
    item: Item,
    point: Point,
    models: OutlinedModels,
    reach = 0,
): boolean {
    const outline = outlineIn(item, models);
    const { x, y } = inItem(item, point);
    const across = Math.abs(x) / Math.max(item.width / 2, reach);
    const along = Math.abs(y) / Math.max(item.depth / 2, reach);

    if (outline === 'oval') {
        return across ** 2 + along ** 2 <= 1;
    }

    return (
        across <= 1 &&
        along <= 1 &&
        (outline === 'rectangle' ||
            outlineParts(item, models).some((part) =>
                closedLine([...part]).every(
                    ({ start, end }) =>
                        cross(subtract(end, start), subtract(point, start)) >=
                        0,
                ),
            ))
    );
}

/** The item on top at a point. */
export function itemAt(
    items: readonly Item[],
    point: Point,
    models: OutlinedModels,
    reach = 0,
): Item | undefined {
    return fromBelow(items).findLast((item) =>
        isOnItem(item, point, models, reach),
    );
}
