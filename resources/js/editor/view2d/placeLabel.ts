import type { Bounds, Point } from '../model/geometry.ts';
import {
    add,
    direction,
    distance,
    scale,
    subtract,
} from '../model/geometry.ts';

export const LABEL_HEIGHT = 20;

export function labelWidth(text: string): number {
    return text.length * 7 + 10;
}

/** Pixels between the label and what it stands beside. */
const GAP = 3;

/** Where along the line a label can go, the best place first. */
const PLACES = [0.5, 0.35, 0.65, 0.2, 0.8];

/**
 * The centre of the label of a line, in pixels. It goes beside the middle, on
 * the side away from `away`. When it would lie on something to avoid, it moves
 * along the line, and then to the other side.
 */
export function placeLabel({
    start,
    end,
    width,
    offset,
    away,
    avoid = [],
}: {
    start: Point;
    end: Point;
    width: number;
    /** Between the line and the label, such as half of a wall. */
    offset: number;
    away?: Point;
    avoid?: readonly Bounds[];
}): Point {
    const along = direction(start, end) ?? { x: 1, y: 0 };
    const length = distance(start, end);
    const at = (share: number) => add(start, scale(along, length * share));
    const middle = at(0.5);
    // Above a horizontal line and left of a vertical one...
    let side = { x: along.y, y: -along.x };

    if (side.y > 0.01 || (Math.abs(side.y) <= 0.01 && side.x > 0)) {
        side = scale(side, -1);
    }

    // ...unless that is the inside of the plan.
    if (away) {
        const { x, y } = subtract(middle, away);

        if (x * side.x + y * side.y < -1) {
            side = scale(side, -1);
        }
    }

    const reach = (towards: Point) =>
        (Math.abs(towards.x) * width + Math.abs(towards.y) * LABEL_HEIGHT) / 2;
    const beside = offset + reach(side) + GAP;
    const places = [side, scale(side, -1)].flatMap((towards) =>
        PLACES.filter(
            (share) =>
                share === 0.5 ||
                Math.min(share, 1 - share) * length >= reach(along),
        ).map((share) => add(at(share), scale(towards, beside))),
    );

    return (
        places.find(({ x, y }) =>
            avoid.every(
                ({ minX, minY, maxX, maxY }) =>
                    x + width / 2 <= minX ||
                    x - width / 2 >= maxX ||
                    y + LABEL_HEIGHT / 2 <= minY ||
                    y - LABEL_HEIGHT / 2 >= maxY,
            ),
        ) ?? places[0]
    );
}
