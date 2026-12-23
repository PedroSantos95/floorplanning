import type { Material, Object3D } from 'three';
import {
    BufferGeometry,
    Float32BufferAttribute,
    Group,
    Mesh,
    ShapeUtils,
    Vector2,
} from 'three';
import type { HomeDocuments } from '../model/documents.ts';
import type { Floor } from '../model/floors.ts';
import { cross, subtract } from '../model/geometry.ts';
import { millimetresToMetres } from '../model/units.ts';
import type { SceneLayer } from './layer.ts';

/** A flat surface that is seen from one side only. */
export type Flat = Floor & {
    /** Above the floor, in millimetres. */
    height: number;
    facing: 'up' | 'down';
};

/** One mesh for every flat surface, such as the floors of the rooms. */
export function createFlatLayer(
    material: Material,
    read: (documents: HomeDocuments) => Flat[],
    shadows: Pick<Object3D, 'castShadow' | 'receiveShadow'>,
): SceneLayer {
    const object = new Group();
    let shown = new Map<string, Mesh>();

    return {
        object,
        isMerged: true,
        update(documents) {
            const before = shown;

            shown = new Map();

            // Rooms have no id, so a surface is known by its shape.
            for (const flat of read(documents)) {
                const key = keyOf(flat);
                const mesh =
                    before.get(key) ??
                    Object.assign(
                        new Mesh(toGeometry(flat), material),
                        shadows,
                    );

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
}

function keyOf({ outline, holes, height }: Flat): string {
    return [outline, ...holes]
        .map((line) => line.map(({ x, y }) => `${x},${y}`).join(' '))
        .concat(String(height))
        .join('|');
}

function toGeometry({ outline, holes, height, facing }: Flat): BufferGeometry {
    const points = [outline, ...holes].flat();
    const toVectors = (line: Flat['outline']) =>
        line.map(({ x, y }) => new Vector2(x, y));
    const triangles = ShapeUtils.triangulateShape(
        toVectors(outline),
        holes.map(toVectors),
    );
    const up = facing === 'up' ? 1 : -1;

    return new BufferGeometry()
        .setAttribute(
            'position',
            new Float32BufferAttribute(
                points.flatMap(({ x, y }) => [
                    millimetresToMetres(x),
                    millimetresToMetres(height),
                    millimetresToMetres(y),
                ]),
                3,
            ),
        )
        .setAttribute(
            'normal',
            new Float32BufferAttribute(
                points.flatMap(() => [0, up, 0]),
                3,
            ),
        )
        .setIndex(
            triangles.flatMap(([a, b, c]) =>
                // Counterclockwise for someone who looks at it.
                cross(
                    subtract(points[b], points[a]),
                    subtract(points[c], points[a]),
                ) *
                    up >
                0
                    ? [a, c, b]
                    : [a, b, c],
            ),
        );
}
