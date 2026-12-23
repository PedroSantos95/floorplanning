import { formatArea } from '../format.ts';
import type { Bounds, Point } from '../model/geometry.ts';
import type { Room } from '../model/rooms.ts';
import { spaceAround } from '../model/rooms.ts';
import type { View } from '../model/viewport.ts';
import { toScreen } from '../model/viewport.ts';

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

/** The labels of all rooms that have space for one at this zoom. */
export function roomLabels(rooms: readonly Room[], view: View): RoomLabel[] {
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

        return [
            {
                name,
                fullName,
                area,
                at: toScreen(view, room.label),
                width:
                    Math.max(area.length, name?.length ?? 0) * LETTER_WIDTH +
                    MARGIN,
                height: (name ? 2 : 1) * LINE_HEIGHT + 4,
            },
        ];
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

function shorten(name: string, letters: number): string {
    const all = Array.from(name);

    return all.length <= letters
        ? name
        : `${all.slice(0, letters - 1).join('')}…`;
}
