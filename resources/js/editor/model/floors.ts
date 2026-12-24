import type { Point } from './geometry.ts';
import type { FloorLook } from './paint.ts';
import { floorLook } from './paint.ts';
import type { Plan } from './plan.ts';
import type { Room } from './rooms.ts';
import { roomsOf } from './rooms.ts';
import { wallOutlines } from './wallOutlines.ts';

/** A flat piece of floor, in millimetres and not rounded. */
export type Floor = { outline: Point[]; holes: Point[][] };

/**
 * The floor of every room, and the floor under each wall with an opening that
 * reaches down to it. A room ends at the inside of its walls, so without the
 * second one there would be a gap in every doorway. The rest of it lies hidden
 * under the wall.
 */
export function floorsOf(plan: Plan): (Floor & { look: FloorLook })[] {
    const outlines = wallOutlines(plan);
    const rooms = roomsOf(plan);
    const open = new Set(
        plan.openings
            .filter(({ sill }) => sill === 0)
            .map(({ wallId }) => wallId),
    );

    return [
        ...rooms.map((room) => ({
            outline: room.outline,
            holes: room.holes,
            look: floorLook(room),
        })),
        ...[...open].flatMap((wallId) => {
            const outline = outlines.get(wallId);

            return outline
                ? [
                      {
                          outline,
                          holes: [],
                          look: floorLook(roomBehind(plan, rooms, wallId)),
                      },
                  ]
                : [];
        }),
    ];
}

/**
 * The room whose floor goes on into a doorway. A closed door stands on the side
 * to which it opens, so that is the room on the other side.
 */
function roomBehind(
    plan: Plan,
    rooms: readonly Room[],
    wallId: string,
): Room | undefined {
    const door = plan.openings.find(
        (opening) => opening.wallId === wallId && opening.type === 'door',
    );
    const swing = door?.type === 'door' ? door.swing : 'left';
    const beside = (side: 'left' | 'right') =>
        rooms.find(({ walls }) =>
            walls.some((wall) => wall.wallId === wallId && wall.side === side),
        );

    return beside(swing === 'left' ? 'right' : 'left') ?? beside(swing);
}
