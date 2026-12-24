import type { Material, Object3D } from 'three';
import {
    BufferGeometry,
    Color,
    Float32BufferAttribute,
    Group,
    MathUtils,
    Mesh,
    ShapeUtils,
    Vector2,
} from 'three';
import type { DrawnHome } from '../model/documents.ts';
import type { Floor } from '../model/floors.ts';
import type { Point } from '../model/geometry.ts';
import { cross, subtract } from '../model/geometry.ts';
import type { FloorLook } from '../model/paint.ts';
import { millimetresToMetres } from '../model/units.ts';
import type { SceneLayer } from './layer.ts';

/** A flat surface that is seen from one side only. */
export type Flat = Floor & {
    /** Above the floor, in millimetres. */
    height: number;
    facing: 'up' | 'down';
    material: Material;
    /** Gives it a colour and a place on a texture, as `materials.floor` needs. */
    look?: FloorLook;
};

/** One mesh for every flat surface, such as the floors of the rooms. */
export function createFlatLayer(
    read: (home: DrawnHome) => Flat[],
    properties: Pick<Object3D, 'castShadow' | 'receiveShadow' | 'name'>,
): SceneLayer {
    const object = new Group();
    let shown = new Map<string, Mesh>();

    return {
        object,
        isMerged: true,
        update(documents) {
            const before = shown;

            shown = new Map();

            // Rooms have no id, so a surface is known by its shape and its look.
            for (const flat of read(documents)) {
                const key = keyOf(flat);
                const mesh =
                    before.get(key) ??
                    Object.assign(
                        new Mesh(toGeometry(flat), flat.material),
                        properties,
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

function keyOf({ outline, holes, height, look }: Flat): string {
    return [outline, ...holes]
        .map((line) => line.map(({ x, y }) => `${x},${y}`).join(' '))
        .concat(
            String(height),
            look ? [look.material, look.colour, look.rotation].join() : '',
        )
        .join('|');
}

/**
 * The place on the texture, in metres from the middle of the plan. So a plank
 * keeps its size and its place when a wall moves.
 */
function placeOnTexture({ x, y }: Point, { rotation }: FloorLook) {
    const angle = MathUtils.degToRad(rotation);
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];

    // On a texture the second axis goes up.
    return [x * cos + y * sin, x * sin - y * cos].map(millimetresToMetres);
}

function toGeometry(flat: Flat): BufferGeometry {
    const geometry = toShape(flat);
    const { look } = flat;

    if (look) {
        const points = [flat.outline, ...flat.holes].flat();
        const colour = new Color(look.colour).toArray();

        geometry
            .setAttribute(
                'uv',
                new Float32BufferAttribute(
                    points.flatMap((point) => placeOnTexture(point, look)),
                    2,
                ),
            )
            .setAttribute(
                'color',
                new Float32BufferAttribute(
                    points.flatMap(() => colour),
                    3,
                ),
            );
    }

    return geometry;
}

function toShape({ outline, holes, height, facing }: Flat): BufferGeometry {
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
