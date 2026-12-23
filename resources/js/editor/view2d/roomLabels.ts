import { formatArea } from '../format.ts';
import type { Bounds, Point } from '../model/geometry.ts';
import { closedLine, encloses } from '../model/geometry.ts';
import type { Room } from '../model/rooms.ts';
import { spaceAround } from '../model/rooms.ts';
import type { View } from '../model/viewport.ts';
import { toPlan, toScreen } from '../model/viewport.ts';
import { shorten } from './shorten.ts';

export const LINE_HEIGHT = 18;

const LETTER_WIDTH = 7.5;
const MARGIN = 12;

export type RoomLabel = {
    /** Shortened when the room is too narrow for it. */
    name?: string;
    fullName?: string;
    area: string;
    /** The centre, in pixels. */
    at: Point;
    width: number;
    height: number;
};

/** Pixels from the usual place of a label to other ones, the nearest first. */
const STEPS_ASIDE: readonly Point[] = Array.from(
    { length: 31 * 31 },
    (_, i) => ({
        x: ((i % 31) - 15) * 24,
        y: (Math.floor(i / 31) - 15) * LINE_HEIGHT,
    }),
).sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));

/**
 * The labels of all rooms that have space for one at this zoom. A label moves
 * aside for what is in `taken`, in pixels, when its room has another place.
 */
export function roomLabels(
    rooms: readonly Room[],
    view: View,
    taken: readonly Bounds[] = [],
): RoomLabel[] {
    return rooms.flatMap((room) => {
        const space = spaceAround(room, room.label);
        const height = 2 * space.y * view.scale;
        const area = formatArea(room.area);
        const letters = Math.floor(
            (2 * space.x * view.scale - MARGIN) / LETTER_WIDTH,
        );

        if (letters < area.length || height < LINE_HEIGHT) {
            return [];
        }

        const fullName = room.details?.name;
        const name =
            fullName && height >= 2 * LINE_HEIGHT
                ? shorten(fullName, letters)
                : undefined;

        const label = {
            name,
            fullName,
            area,
            at: toScreen(view, room.label),
            width:
                Math.max(area.length, name?.length ?? 0) * LETTER_WIDTH +
                MARGIN,
            height: (name ? 2 : 1) * LINE_HEIGHT + 4,
        };

        return [{ ...label, at: freePlace(label, room, view, taken) }];
    });
}

export function labelBounds({ at, width, height }: RoomLabel): Bounds {
    return {
        minX: at.x - width / 2,
        minY: at.y - height / 2,
        maxX: at.x + width / 2,
        maxY: at.y + height / 2,
    };
}

function freePlace(
    label: RoomLabel,
    room: Room,
    view: View,
    taken: readonly Bounds[],
): Point {
    const isFree = (at: Point) => {
        const { minX, minY, maxX, maxY } = labelBounds({ ...label, at });

        return taken.every(
            (other) =>
                maxX <= other.minX ||
                minX >= other.maxX ||
                maxY <= other.minY ||
                minY >= other.maxY,
        );
    };

    if (isFree(label.at)) {
        return label.at;
    }

    const lines = [room.outline, ...room.holes].flatMap(closedLine);

    const place = STEPS_ASIDE.map(({ x, y }) => ({
        x: label.at.x + x,
        y: label.at.y + y,
    })).find((at) => {
        const point = toPlan(view, at);

        if (!isFree(at) || !encloses(lines, point)) {
            return false;
        }

        const space = spaceAround(room, point);

        return (
            space.x * view.scale >= label.width / 2 &&
            space.y * view.scale >= label.height / 2
        );
    });

    return place ?? label.at;
}
