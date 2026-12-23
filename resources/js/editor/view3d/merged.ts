import type { BufferGeometry, Material, Object3D } from 'three';
import { Group, Mesh } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type Merged = {
    readonly object: Group;
    /** Something in the sources has changed. */
    update: () => void;
    dispose: () => void;
};

/**
 * Shows the meshes of other objects as one mesh for every material. To draw a
 * hundred walls apart takes a slow computer longer than everything else, and
 * they are drawn twice when the sun moves. The sources are not in the scene.
 */
export function createMerged(sources: readonly Object3D[]): Merged {
    const object = new Group();

    const clear = () => {
        for (const mesh of object.children as Mesh[]) {
            mesh.geometry.dispose();
        }

        object.clear();
    };

    return {
        object,
        update() {
            clear();

            for (const alike of groupsOf(sources)) {
                const [{ material, castShadow, receiveShadow }] = alike;

                object.add(
                    Object.assign(new Mesh(merge(alike), material), {
                        castShadow,
                        receiveShadow,
                    }),
                );
            }
        },
        dispose: clear,
    };
}

/** Meshes that can be one: the same material, and the same for shadows. */
function groupsOf(sources: readonly Object3D[]): Iterable<Mesh[]> {
    const groups = new Map<string, Mesh[]>();

    for (const source of sources) {
        source.updateMatrixWorld();
        source.traverse((part) => {
            if (
                !(part instanceof Mesh) ||
                !part.geometry.getAttribute('position')?.count
            ) {
                return;
            }

            const mesh = part as Mesh<BufferGeometry, Material>;
            const { material, castShadow, receiveShadow } = mesh;
            const key = [material.uuid, castShadow, receiveShadow].join();

            groups.set(key, [...(groups.get(key) ?? []), mesh]);
        });
    }

    return groups.values();
}

function merge(meshes: readonly Mesh[]): BufferGeometry {
    // Only what all of them have can be in one geometry.
    const names = Object.keys(meshes[0].geometry.attributes).filter((name) =>
        meshes.every(({ geometry }) => geometry.hasAttribute(name)),
    );

    return mergeGeometries(
        meshes.map(({ geometry, matrixWorld }) => {
            const copy = geometry.index
                ? geometry.toNonIndexed()
                : geometry.clone();

            for (const name of Object.keys(copy.attributes)) {
                if (!names.includes(name)) {
                    copy.deleteAttribute(name);
                }
            }

            return copy.applyMatrix4(matrixWorld);
        }),
    );
}
