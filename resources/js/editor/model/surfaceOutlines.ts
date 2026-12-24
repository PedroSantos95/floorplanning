import type { Point } from './geometry.ts';
import type { Plan } from './plan.ts';
import type { Selected } from './selection.ts';
import { selectedFace, selectedRoom } from './selection.ts';
import { wallFaces } from './wallOutlines.ts';

/** A corner of a closed line in the scene, in millimetres. */
type Corner = Point & { level: number };

/** The lines around what is selected to be painted: a room or a wall face. */
export function surfaceOutlines(
    plan: Plan,
    selection: readonly Selected[],
): Corner[][] {
    const room = selectedRoom(plan, selection);
    const face = selectedFace(selection);
    const at = (points: readonly Point[], level: number): Corner[] =>
        points.map(({ x, y }) => ({ x, y, level }));

    if (room) {
        return [room.outline, ...room.holes].map((line) => at(line, 0));
    }

    const line = face && wallFaces(plan).get(face.wallId)?.[face.side];
    const height = plan.walls.find(({ id }) => id === face?.wallId)?.height;

    return line && height
        ? [[...at(line, 0), ...at(line, height).toReversed()]]
        : [];
}
