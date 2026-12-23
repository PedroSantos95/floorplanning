import {
    BufferGeometry,
    Float32BufferAttribute,
    Group,
    Mesh,
    ShapeUtils,
    Vector2,
} from 'three';
import type { Floor } from '../model/floors.ts';
import { floorsOf } from '../model/floors.ts';
import { cross, subtract } from '../model/geometry.ts';
import { millimetresToMetres } from '../model/units.ts';
import type { CreateLayer } from './layer.ts';

/** One mesh for every piece of floor. */
export const createFloorLayer: CreateLayer = ({ floor: material }) => {
    const object = new Group();
    let shown = new Map<string, Mesh>();

    return {
        object,
        update({ plan }) {
            const before = shown;

            shown = new Map();

            // Rooms have no id, so a floor is known by its shape.
            for (const floor of floorsOf(plan)) {
                const key = keyOf(floor);
                const mesh =
                    before.get(key) ?? new Mesh(toGeometry(floor), material);

                before.delete(key);
                shown.set(key, mesh);
                object.add(mesh);
            }

            for (const mesh of before.values()) {
                object.remove(mesh);
                mesh.geometry.dispose();
            }
        },
        dispose() {
            shown.forEach((mesh) => mesh.geometry.dispose());
        },
    };
};

function keyOf({ outline, holes }: Floor): string {
    return [outline, ...holes]
        .map((line) => line.map(({ x, y }) => `${x},${y}`).join(' '))
        .join('|');
}

function toGeometry({ outline, holes }: Floor): BufferGeometry {
    const points = [outline, ...holes].flat();
    const toVectors = (line: Floor['outline']) =>
        line.map(({ x, y }) => new Vector2(x, y));
    const triangles = ShapeUtils.triangulateShape(
        toVectors(outline),
        holes.map(toVectors),
    );

    return new BufferGeometry()
        .setAttribute(
            'position',
            new Float32BufferAttribute(
                points.flatMap(({ x, y }) => [
                    millimetresToMetres(x),
                    0,
                    millimetresToMetres(y),
                ]),
                3,
            ),
        )
        .setAttribute(
            'normal',
            new Float32BufferAttribute(
                points.flatMap(() => [0, 1, 0]),
                3,
            ),
        )
        .setIndex(
            triangles.flatMap(([a, b, c]) =>
                // Counterclockwise from above is what looks up.
                cross(
                    subtract(points[b], points[a]),
                    subtract(points[c], points[a]),
                ) > 0
                    ? [a, c, b]
                    : [a, b, c],
            ),
        );
}
