import {
    BufferGeometry,
    Color,
    Float32BufferAttribute,
    Group,
    Mesh,
} from 'three';
import { DEFAULT_WALL_COLOUR, faceColours } from '../model/paint.ts';
import { millimetresToMetres } from '../model/units.ts';
import type { Surface, SurfacePart } from '../model/wallParts.ts';
import { wallSurfaces } from '../model/wallParts.ts';
import type { WallSide } from '../model/wallSegments.ts';
import type { CreateLayer } from './layer.ts';

type FaceColours = Record<WallSide, string>;

/** What a mesh of a wall knows, to tell which face was clicked. */
export type WallMeshData = { wallId: string; parts: SurfacePart[] };

/**
 * One mesh for every wall, without the holes of its openings. The colours are
 * in its points and not in the material, so that all walls stay one mesh when
 * they are merged.
 */
export const createWallLayer: CreateLayer = ({ wall: material }) => {
    const object = new Group();
    const shown = new Map<
        string,
        { surface: Surface; colours: FaceColours; mesh: Mesh }
    >();

    const remove = (wallId: string, mesh: Mesh) => {
        shown.delete(wallId);
        object.remove(mesh);
        mesh.geometry.dispose();
    };

    return {
        object,
        isMerged: true,
        update({ plan, settings }) {
            const surfaces = wallSurfaces(plan);
            const painted = faceColours(plan, settings.outsideColour);

            for (const [wallId, { mesh }] of shown) {
                if (!surfaces.has(wallId)) {
                    remove(wallId, mesh);
                }
            }

            for (const [wallId, surface] of surfaces) {
                const colours = painted.get(wallId)!;
                const before = shown.get(wallId);

                // A wall also looks different when a wall beside it changes.
                if (
                    before &&
                    before.colours.left === colours.left &&
                    before.colours.right === colours.right &&
                    isSame(before.surface, surface)
                ) {
                    continue;
                }

                if (before) {
                    remove(wallId, before.mesh);
                }

                const mesh = new Mesh(toGeometry(surface, colours), material);
                const data: WallMeshData = { wallId, parts: surface.parts };

                mesh.name = 'wall';
                mesh.userData = data;
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                shown.set(wallId, { surface, colours, mesh });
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

function toGeometry(
    { positions, normals, parts }: Surface,
    { left, right }: FaceColours,
): BufferGeometry {
    const colours: Record<SurfacePart, number[]> = {
        left: new Color(left).toArray(),
        right: new Color(right).toArray(),
        top: new Color(DEFAULT_WALL_COLOUR).toArray(),
        // White like a frame, unless the wall has one colour all around.
        between: new Color(
            left === right ? left : DEFAULT_WALL_COLOUR,
        ).toArray(),
    };

    return new BufferGeometry()
        .setAttribute(
            'position',
            new Float32BufferAttribute(positions.map(millimetresToMetres), 3),
        )
        .setAttribute('normal', new Float32BufferAttribute(normals, 3))
        .setAttribute(
            'color',
            new Float32BufferAttribute(
                parts.flatMap((part) => [
                    ...colours[part],
                    ...colours[part],
                    ...colours[part],
                ]),
                3,
            ),
        );
}
