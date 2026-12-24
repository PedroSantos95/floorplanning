import type { Bounds, Point } from './geometry.ts';
import { boundsOf } from './geometry.ts';
import type { Item } from './items.ts';
import limits from './limits.json' with { type: 'json' };
import { doorSwing, openingOutline } from './openings.ts';
import type { OutlinedModels } from './outline.ts';
import { outlineOf } from './outline.ts';
import { isRug, overlapWith, TOUCHING, verticalRange } from './overlaps.ts';
import type { DoorOpening, HomeSettings, Plan } from './plan.ts';
import type { Models, Reach, RoomReach } from './reach.ts';
import { findReach, isNear, LEAST_FLOOR } from './reach.ts';
import { roomsOf } from './rooms.ts';
import type { Selected } from './selection.ts';
import type { Warning } from './warnings.ts';
import { spaceOf, stateOf } from './warnings.ts';

/** The home as it is when nobody is dragging anything. */
export type WalkedHome = {
    plan: Plan;
    items: readonly Item[];
    settings: Pick<HomeSettings, 'walkwayWidth'>;
};

export type Walkways = { warnings: readonly Warning[]; reach: Reach };

/**
 * Doors that cannot open and floor that nobody gets to. Give the result of the
 * last check, so that only the rooms that have changed are worked out again.
 */
export function findWalkways(
    { plan, items, settings: { walkwayWidth } }: WalkedHome,
    models: Models,
    before?: Walkways,
): Walkways {
    const reach = findReach(
        { plan, items, walkwayWidth },
        models,
        before?.reach,
    );

    return {
        reach,
        warnings: [
            ...findBlockedDoors(plan, items, models),
            ...reach.rooms.flatMap(
                (room) => warningOf(room, walkwayWidth) ?? [],
            ),
        ],
    };
}

/** One warning for each item in the swing of a door or in its doorway. */
export function findBlockedDoors(
    plan: Plan,
    items: readonly Item[],
    models: OutlinedModels,
): Warning[] {
    const standing = items
        .filter((item) => !isRug(item))
        .map((item) => ({ item, bounds: boundsOf(outlineOf(item, models))! }));

    return plan.openings.flatMap((door) => {
        const swing = door.type === 'door' && doorSwing(plan, door);

        if (door.type !== 'door' || !swing) {
            return [];
        }

        const doorway = openingOutline(plan, door);
        const around: Bounds = boundsOf([...swing.area, ...doorway])!;
        const isInTheWay = ({ item, bounds }: (typeof standing)[number]) =>
            isNear(bounds, around) &&
            // It can hang above the door.
            verticalRange(plan, item).bottom < door.height - TOUCHING;

        return standing.filter(isInTheWay).flatMap(({ item }): Warning[] => {
            const isInDoorway =
                overlapWith(item, doorway, models) !== undefined;

            return isInDoorway || overlapWith(item, swing.area, models)
                ? [
                      {
                          kind: 'item_blocks_door',
                          about: [
                              { kind: 'item', id: item.id },
                              { kind: 'opening', id: door.id },
                          ],
                          area: isInDoorway
                              ? [swing.area, doorway]
                              : [swing.area],
                          roomName: roomNameOf(plan, door),
                          state: stateOf([swing.area, doorway]),
                      },
                  ]
                : [];
        });
    });
}

/** The room a door opens into gives it its name, or else the one behind it. */
function roomNameOf(plan: Plan, door: DoorOpening): string | undefined {
    const behind = door.swing === 'left' ? 'right' : 'left';

    return [door.swing, behind]
        .map(
            (side) =>
                roomsOf(plan).find(({ walls }) =>
                    walls.some(
                        (wall) =>
                            wall.wallId === door.wallId && wall.side === side,
                    ),
                )?.details?.name,
        )
        .find(Boolean);
}

/** A room has one warning at most, for what is worst. */
function warningOf(
    { room, doors, isEntered, parts, unreached, atDoors }: RoomReach,
    walkwayWidth: number,
): Warning | undefined {
    const about = [...new Set(room.walls.map(({ wallId }) => wallId))]
        .slice(0, limits.dismissalIds)
        .map((id): Selected => ({ kind: 'wall', id }));
    const roomName = room.details?.name;

    if (doors.length === 0) {
        return {
            kind: 'room_has_no_door',
            about,
            area: [],
            roomName,
            state: stateOf([room.outline]),
        };
    }

    // Nobody walks into a cupboard.
    if (room.area < LEAST_FLOOR || (isEntered && parts.length === 0)) {
        return undefined;
    }

    const area: readonly Point[][] = isEntered ? parts : unreached;

    return {
        kind: isEntered ? 'floor_cannot_be_reached' : 'room_cannot_be_entered',
        about,
        area,
        isFloor: true,
        roomName,
        state: stateOf([
            walkwayWidth,
            area,
            doors.map(({ wallId, offset, width }) => [wallId, offset, width]),
            // Without their ids, which are others in a copy of the variant.
            isEntered
                ? []
                : atDoors.map((item) => ({ ...spaceOf(item), id: undefined })),
        ]),
    };
}
