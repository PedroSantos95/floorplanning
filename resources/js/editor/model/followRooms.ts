import { distance, encloses } from './geometry.ts';
import type { Plan } from './plan.ts';
import type { Room } from './rooms.ts';
import { roomsOf } from './rooms.ts';
import { wallSegments } from './wallSegments.ts';

/**
 * Keep what the user has said about a room with that room when walls change.
 * It compares the plan before and after the whole change, because a room is
 * only there when all its walls are.
 *
 * - A room is recognised by its walls, so its walls can move past the point of
 *   its entry. The point then moves back into the room.
 * - Of a divided room, the part that holds the label keeps the name.
 * - Of several rooms that become one, the largest gives the name. The entries
 *   of the others stay behind it and come back when they are divided again.
 * - An entry whose room is opened stays where it is, for when it is closed
 *   again. It goes with the last of the walls, or when a room that was there
 *   already takes its place.
 */
export function roomsFollowWalls(before: Plan, after: Plan): Plan {
    const entries = after.rooms ?? [];

    if (entries.length === 0) {
        return after;
    }

    if (after.walls.length === 0) {
        return { ...after, rooms: [] };
    }

    const { partsOf, isNew } = compareRooms(before, after);
    const now = roomsOf(after);
    const wallsLeft = new Set(after.walls.map(({ id }) => id));

    const placed = entries.flatMap((entry) => {
        const from = roomsOf(before).find(({ lines }) =>
            encloses(lines, entry),
        );
        const parts = from ? partsOf(from) : [];

        if (!from || parts.length === 0) {
            const at = now.find(({ lines }) => encloses(lines, entry));
            const isGone =
                from?.walls.every(({ wallId }) => !wallsLeft.has(wallId)) ??
                false;

            return isGone || (at && !isNew(at))
                ? []
                : [{ entry, room: at, size: 0 }];
        }

        const isShown = from.details === entry;
        const point = isShown ? from.label : entry;
        const room =
            parts.find(({ lines }) => encloses(lines, point)) ?? parts[0];

        return [
            {
                entry: encloses(room.lines, entry)
                    ? entry
                    : { ...entry, ...room.label },
                room,
                size: isShown ? from.area : 0,
            },
        ];
    });

    // The first entry in a room is the one it takes.
    const isFirst = (one: (typeof placed)[number]) =>
        one.size > 0 &&
        placed.every(
            (other) => other.room !== one.room || other.size <= one.size,
        );
    const rooms = [
        ...placed.filter(isFirst),
        ...placed.filter((one) => !isFirst(one)),
    ].map(({ entry }) => entry);

    return rooms.length === entries.length &&
        rooms.every((entry, index) => entry === entries[index])
        ? after
        : { ...after, rooms };
}

function compareRooms(before: Plan, after: Plan) {
    const old = roomsOf(before);
    const now = roomsOf(after);
    const lengths = new Map(
        wallSegments(after).map(({ wall, segment }) => [
            wall.id,
            distance(segment.start, segment.end),
        ]),
    );
    const key = ({ wallId, side }: Room['walls'][number]) => wallId + side;
    const oldSides = new Set(old.flatMap(({ walls }) => walls.map(key)));

    /** All its walls are new, or they were turned to another side. */
    const hasOnlyNewSides = new Set(
        now.filter(({ walls }) => !walls.some((one) => oldSides.has(key(one)))),
    );

    /** The rooms that share most of a list come first. */
    const sharing = (
        rooms: Iterable<Room>,
        of: (wall: Room['walls'][number]) => string,
        from: Room,
    ) => {
        const own = new Set(from.walls.map(of));

        return [...rooms]
            .map((room) => ({
                room,
                shared: room.walls
                    .filter((wall) => own.has(of(wall)))
                    .reduce((sum, wall) => sum + lengths.get(wall.wallId)!, 0),
            }))
            .filter(({ shared }) => shared > 0)
            .sort((a, b) => b.shared - a.shared)
            .map(({ room }) => room);
    };

    return {
        /** What has become of a room, the largest part of its walls first. */
        partsOf: (room: Room): Room[] => {
            const parts = [
                ...sharing(now, key, room),
                ...[...hasOnlyNewSides].filter(({ label }) =>
                    encloses(room.lines, label),
                ),
            ];

            // A corner that is dragged through a wall turns the room over.
            return parts.length > 0
                ? parts
                : sharing(hasOnlyNewSides, ({ wallId }) => wallId, room);
        },
        /** Whether a room was not there before in any shape. */
        isNew: (room: Room) =>
            hasOnlyNewSides.has(room) &&
            !old.some(({ lines }) => encloses(lines, room.label)),
    };
}
