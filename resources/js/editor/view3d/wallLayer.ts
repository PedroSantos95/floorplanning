import { BufferGeometry, Float32BufferAttribute, Group, Mesh } from 'three';
import { millimetresToMetres } from '../model/units.ts';
import type { Surface } from '../model/wallParts.ts';
import { wallSurfaces } from '../model/wallParts.ts';
import type { CreateLayer } from './layer.ts';

/** One mesh for every wall, without the holes of its openings. */
export const createWallLayer: CreateLayer = ({ wall: material }) => {
    const object = new Group();
    const shown = new Map<string, { surface: Surface; mesh: Mesh }>();

    const remove = (wallId: string, mesh: Mesh) => {
        shown.delete(wallId);
        object.remove(mesh);
        mesh.geometry.dispose();
    };

    return {
        object,
        isMerged: true,
        update({ plan }) {
            const surfaces = wallSurfaces(plan);

            for (const [wallId, { mesh }] of shown) {
                if (!surfaces.has(wallId)) {
                    remove(wallId, mesh);
                }
            }

            for (const [wallId, surface] of surfaces) {
                const before = shown.get(wallId);

                // A wall also looks different when a wall beside it changes.
                if (before && isSame(before.surface, surface)) {
                    continue;
                }

                if (before) {
                    remove(wallId, before.mesh);
                }

                const mesh = new Mesh(toGeometry(surface), material);

                mesh.castShadow = true;
                mesh.receiveShadow = true;
                shown.set(wallId, { surface, mesh });
                object.add(mesh);
            }
        },
        dispose() {
            shown.forEach(({ mesh }) => mesh.geometry.dispose());
        },
    };
};

/** The normals follow from the positions. */
function isSame({ positions: a }: Surface, { positions: b }: Surface): boolean {
    return a.length === b.length && a.every((value, at) => value === b[at]);
}

function toGeometry({ positions, normals }: Surface): BufferGeometry {
    return new BufferGeometry()
        .setAttribute(
            'position',
            new Float32BufferAttribute(positions.map(millimetresToMetres), 3),
        )
        .setAttribute('normal', new Float32BufferAttribute(normals, 3));
}
