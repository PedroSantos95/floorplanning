import type { Point } from './geometry.ts';
import { add, distance, roundPoint } from './geometry.ts';
import limits from './limits.json' with { type: 'json' };
import type { Measurement, Plan } from './plan.ts';
import type { NewId } from './walls.ts';
import { isInside, randomId } from './walls.ts';

/*
 * Measurements are fixed points. No rule about walls, rooms or items looks at
 * them, and they do not follow what they were measured on.
 */

export type MeasurementEnd = 'start' | 'end';

/** Why a measurement was not made. */
export type MeasurementRefusal = 'same_place' | 'outside' | 'too_many';

const NONE: readonly Measurement[] = [];

export function measurementsOf(plan: Plan): readonly Measurement[] {
    return plan.measurements ?? NONE;
}

/** In whole millimetres. */
export function lengthOf({
    start,
    end,
}: Pick<Measurement, 'start' | 'end'>): number {
    return Math.round(distance(start, end));
}

/** The same plan comes back when there is already one between these points. */
export function addMeasurement(
    plan: Plan,
    from: Point,
    to: Point,
    newId: NewId = randomId,
): { plan: Plan } | { refused: MeasurementRefusal } {
    const [start, end] = [roundPoint(from), roundPoint(to)];
    const current = measurementsOf(plan);

    if (isSamePoint(start, end)) {
        return { refused: 'same_place' };
    }

    if (!isInside(start) || !isInside(end)) {
        return { refused: 'outside' };
    }

    if (
        current.some(
            (one) =>
                (isSamePoint(one.start, start) && isSamePoint(one.end, end)) ||
                (isSamePoint(one.start, end) && isSamePoint(one.end, start)),
        )
    ) {
        return { plan };
    }

    return current.length >= limits.measurements
        ? { refused: 'too_many' }
        : withMeasurements(plan, [...current, { id: newId(), start, end }]);
}

export function moveMeasurements(
    plan: Plan,
    ids: ReadonlySet<string>,
    by: Point,
): { plan: Plan } | { refused: 'outside' } {
    return change(plan, ids, ({ start, end }) => ({
        start: roundPoint(add(start, by)),
        end: roundPoint(add(end, by)),
    }));
}

/** Put one end somewhere else. On the other end it stays where it is. */
export function moveMeasurementEnd(
    plan: Plan,
    id: string,
    which: MeasurementEnd,
    to: Point,
): { plan: Plan } | { refused: 'outside' } {
    return change(plan, new Set([id]), (one) => {
        const moved = { ...one, [which]: roundPoint(to) };

        return isSamePoint(moved.start, moved.end) ? one : moved;
    });
}

export function removeMeasurements(plan: Plan, ids: ReadonlySet<string>): Plan {
    const current = measurementsOf(plan);

    return current.some(({ id }) => ids.has(id))
        ? withMeasurements(
              plan,
              current.filter(({ id }) => !ids.has(id)),
          ).plan
        : plan;
}

export function clearMeasurements(plan: Plan): Plan {
    return measurementsOf(plan).length > 0
        ? withMeasurements(plan, []).plan
        : plan;
}

/** Without any, the plan is as it was before the first one. */
function withMeasurements(
    plan: Plan,
    measurements: Measurement[],
): { plan: Plan } {
    const { measurements: _, ...others } = plan;

    return {
        plan: measurements.length > 0 ? { ...others, measurements } : others,
    };
}

function change(
    plan: Plan,
    ids: ReadonlySet<string>,
    changeOf: (one: Measurement) => Pick<Measurement, 'start' | 'end'>,
): { plan: Plan } | { refused: 'outside' } {
    const current = measurementsOf(plan);
    const changed = current.map((one) => {
        if (!ids.has(one.id)) {
            return one;
        }

        const { start, end } = changeOf(one);

        return isSamePoint(start, one.start) && isSamePoint(end, one.end)
            ? one
            : { ...one, start, end };
    });

    if (changed.every((one, index) => one === current[index])) {
        return { plan };
    }

    return changed.every(({ start, end }) => isInside(start) && isInside(end))
        ? withMeasurements(plan, changed)
        : { refused: 'outside' };
}

function isSamePoint(a: Point, b: Point): boolean {
    return a.x === b.x && a.y === b.y;
}
