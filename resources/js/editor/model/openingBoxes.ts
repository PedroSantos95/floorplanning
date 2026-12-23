import type { Point } from './geometry.ts';
import { add, direction, distance, middle, scale } from './geometry.ts';
import { doorSwing, openingSegment } from './openings.ts';
import type { DoorOpening, Opening, Plan, WindowOpening } from './plan.ts';

/** A box that stands on the plan, in millimetres. */
export type OpeningBox = {
    kind: 'leaf' | 'frame' | 'pane';
    /** Its middle, seen from above. */
    centre: Point;
    /** The direction of `length`. `thickness` is square to it. */
    along: Point;
    length: number;
    thickness: number;
    /** Above the floor. */
    bottom: number;
    top: number;
};

const LEAF_THICKNESS = 40;
const PANE_THICKNESS = 10;
/** How wide the frame of a window looks from the front, and how deep it is. */
const FRAME = { width: 50, depth: 60 };

/** What fills the hole of an opening: an open door, or a framed pane. */
export function openingBoxes(plan: Plan, opening: Opening): OpeningBox[] {
    return opening.type === 'door'
        ? openDoor(plan, opening)
        : framedPane(plan, opening);
}

/** The leaf of a door that is fully open, as the plan draws it. */
function openDoor(plan: Plan, door: DoorOpening): OpeningBox[] {
    const swing = doorSwing(plan, door);

    if (!swing) {
        return [];
    }

    const { hinge, arc } = swing;
    const inwards = direction(hinge, arc.at(-1)!)!;

    return [
        {
            kind: 'leaf',
            centre: add(
                middle(hinge, arc[0]),
                scale(inwards, LEAF_THICKNESS / 2),
            ),
            along: direction(hinge, arc[0])!,
            length: door.width,
            thickness: LEAF_THICKNESS,
            bottom: 0,
            top: door.height,
        },
    ];
}

function framedPane(plan: Plan, window: WindowOpening): OpeningBox[] {
    const segment = openingSegment(plan, window);
    const wall = plan.walls.find(({ id }) => id === window.wallId);

    if (!segment || !wall) {
        return [];
    }

    const { start, end } = segment;
    const along = direction(start, end)!;
    const centre = middle(start, end);
    const width = Math.min(FRAME.width, window.width / 4, window.height / 4);
    const bottom = window.sill;
    const top = window.sill + window.height;
    const inside = {
        centre,
        along,
        length: distance(start, end) - 2 * width,
    };
    const frame = {
        kind: 'frame',
        along,
        thickness: Math.min(FRAME.depth, wall.thickness * 0.6),
    } as const;
    const post = { ...frame, length: width, bottom, top };

    return [
        { ...post, centre: add(start, scale(along, width / 2)) },
        { ...post, centre: add(end, scale(along, -width / 2)) },
        { ...frame, ...inside, bottom, top: bottom + width },
        { ...frame, ...inside, bottom: top - width, top },
        {
            ...inside,
            kind: 'pane',
            thickness: Math.min(PANE_THICKNESS, wall.thickness / 4),
            bottom: bottom + width,
            top: top - width,
        },
    ];
}
