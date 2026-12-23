import type { Bounds, Point } from './geometry.ts';
import { add, boundsOf, dot, scale, subtract } from './geometry.ts';
import type { Item, Placement } from './items.ts';

/*
 * The place an item takes on the plan, seen from above.
 *
 * This is the one place that says which way a rotation turns: a larger rotation
 * turns an item clockwise on the plan, where `y` grows downwards. At 0 the front
 * faces down (`+y`), at 90 to the left, at 180 up and at 270 to the right. The
 * front of a model file faces `+z`, which is `+y` of the plan, and Three.js
 * turns the other way round, so in the 3D scene an item has
 *
 *     object.rotation.y = -item.rotation * (Math.PI / 180)
 */

/** Anything no higher than this lies under other things, such as a rug. */
const FLAT_HEIGHT = 50;

/** Turn a direction clockwise on the plan. */
export function turned({ x, y }: Point, degrees: number): Point {
    const angle = (degrees * Math.PI) / 180;
    const [sine, cosine] = [Math.sin(angle), Math.cos(angle)];

    return { x: x * cosine - y * sine, y: x * sine + y * cosine };
}

/** The same rotation from 0 up to 360, in tenths of a degree. */
export function normalRotation(degrees: number): number {
    const rotation = Number((((degrees % 360) + 360) % 360).toFixed(1));

    return rotation === 360 ? 0 : rotation;
}

/** The direction in which the front faces, with length 1. */
export function frontOf({ rotation }: Pick<Item, 'rotation'>): Point {
    return turned({ x: 0, y: 1 }, rotation);
}

/** The rotation in which the front faces along a direction. */
export function rotationFacing({ x, y }: Point): number {
    return normalRotation((Math.atan2(-x, y) * 180) / Math.PI);
}

/** A point of the item itself, `x` to its right and `y` to its front. */
export function onPlan(item: Placement, own: Point): Point {
    return add(item, turned(own, item.rotation));
}

/** The reverse of `onPlan`: where a point of the plan is for the item. */
export function inItem(item: Placement, point: Point): Point {
    return turned(subtract(point, item), -item.rotation);
}

/**
 * The four corners, clockwise on the plan and not rounded: at the back left and
 * right, then at the front right and left, as seen on the plan at rotation 0.
 */
export function footprintOf(
    item: Placement & Pick<Item, 'width' | 'depth'>,
): [Point, Point, Point, Point] {
    const [x, y] = [item.width / 2, item.depth / 2];

    return [
        onPlan(item, { x: -x, y: -y }),
        onPlan(item, { x, y: -y }),
        onPlan(item, { x, y }),
        onPlan(item, { x: -x, y }),
    ];
}

/** How far an item reaches from its middle in a direction of length 1. */
export function halfAlong(
    { rotation, width, depth }: Pick<Item, 'rotation' | 'width' | 'depth'>,
    direction: Point,
): number {
    const { x, y } = turned(direction, -rotation);

    return (Math.abs(x) * width + Math.abs(y) * depth) / 2;
}

/**
 * How far one item would have to move to be free of the other, in millimetres
 * and not rounded. It is 0 or less when they do not overlap.
 */
export function overlapDepth(a: Item, b: Item): number {
    const between = subtract(a, b);

    return Math.min(
        ...[a.rotation, b.rotation].flatMap((rotation) =>
            [
                { x: 1, y: 0 },
                { x: 0, y: 1 },
            ].map((side) => {
                const axis = turned(side, rotation);

                return (
                    halfAlong(a, axis) +
                    halfAlong(b, axis) -
                    Math.abs(dot(between, axis))
                );
            }),
        ),
    );
}

export function itemsBounds(items: readonly Item[]): Bounds | undefined {
    return boundsOf(items.flatMap((item) => footprintOf(item)));
}

/** Whether it lies under other things instead of beside them. */
export function isFlat({ height }: Pick<Item, 'height'>): boolean {
    return height <= FLAT_HEIGHT;
}

/**
 * The items in the order in which they are drawn: rugs first, lamps on the
 * ceiling last, and a small item on top of a larger one, so that it can still
 * be seen and clicked.
 */
export function fromBelow(items: readonly Item[]): Item[] {
    const layer = (item: Item) =>
        item.mount === 'ceiling' ? 2 : isFlat(item) ? 0 : 1;

    return [...items].sort(
        (a, b) => layer(a) - layer(b) || b.width * b.depth - a.width * a.depth,
    );
}

/** Whether a point is on an item, or within `reach` of the middle of a small one. */
export function isOnItem(item: Item, point: Point, reach = 0): boolean {
    const { x, y } = inItem(item, point);

    return (
        Math.abs(x) <= Math.max(item.width / 2, reach) &&
        Math.abs(y) <= Math.max(item.depth / 2, reach)
    );
}

/** The item on top at a point. */
export function itemAt(
    items: readonly Item[],
    point: Point,
    reach = 0,
): Item | undefined {
    return fromBelow(items).findLast((item) => isOnItem(item, point, reach));
}

/** Where the handle that turns an item is, `away` from the middle of its back. */
export function turnHandle(item: Item, away: number): Point {
    return add(item, scale(frontOf(item), -(item.depth / 2 + away)));
}

/** How far the direction from `centre` turns between two points, in degrees. */
export function angleBetween(centre: Point, from: Point, to: Point): number {
    const angle = ({ x, y }: Point) => (Math.atan2(y, x) * 180) / Math.PI;

    return angle(subtract(to, centre)) - angle(subtract(from, centre));
}
