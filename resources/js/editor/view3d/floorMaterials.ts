import type { Material, Texture } from 'three';
import {
    MeshStandardMaterial,
    RepeatWrapping,
    SRGBColorSpace,
    TextureLoader,
} from 'three';
import { FLOOR_MATERIALS } from '../model/paint.ts';
import { metresToMillimetres } from '../model/units.ts';

export type FloorMaterials = {
    /**
     * The material of a floor with a texture, the same one for every room. The
     * files start to load when it is first asked for. Until they are there it
     * has the average colour.
     */
    get: (id: string) => Material;
    /** Release what no floor uses any more. */
    keepOnly: (ids: ReadonlySet<string>) => void;
    dispose: () => void;
};

const MAPS = ['colour', 'normal', 'roughness'] as const;

/** Keeps the lines between planks sharp towards the back of a room. */
const ANISOTROPY = 8;

const loadTexture = (url: string): Promise<Texture> =>
    new TextureLoader().loadAsync(url);

/** Loads the textures of floors, and only of those that are in the home. */
export function createFloorMaterials({
    onLoad,
    load = loadTexture,
}: {
    /** A floor looks different now. */
    onLoad: () => void;
    load?: (url: string) => Promise<Texture>;
}): FloorMaterials {
    const shown = new Map<string, MeshStandardMaterial>();

    const release = (id: string, material: MeshStandardMaterial) => {
        shown.delete(id);
        material.map?.dispose();
        material.normalMap?.dispose();
        material.roughnessMap?.dispose();
        material.dispose();
    };

    const fetchMaps = async (id: string, material: MeshStandardMaterial) => {
        const { width, depth } = FLOOR_MATERIALS.find((one) => one.id === id)!;
        const answers = await Promise.allSettled(
            MAPS.map((map) => load(`/materials/${id}-${map}.webp`)),
        );
        const textures = answers.flatMap((answer) =>
            answer.status === 'fulfilled' ? [answer.value] : [],
        );

        // It was released in the meantime, or a file is missing.
        if (shown.get(id) !== material || textures.length < MAPS.length) {
            textures.forEach((texture) => texture.dispose());
            answers.forEach((answer) => {
                if (answer.status === 'rejected') {
                    console.error(answer.reason);
                }
            });

            return;
        }

        for (const texture of textures) {
            texture.wrapS = texture.wrapT = RepeatWrapping;
            // The floor gives its place in metres.
            texture.repeat.set(
                metresToMillimetres(1) / width,
                metresToMillimetres(1) / depth,
            );
            texture.anisotropy = ANISOTROPY;
        }

        const [map, normalMap, roughnessMap] = textures;

        map.colorSpace = SRGBColorSpace;
        Object.assign(material, { map, normalMap, roughnessMap });
        material.color.set(0xffffff);
        material.roughness = 1;
        material.needsUpdate = true;
        onLoad();
    };

    return {
        get(id) {
            const known = shown.get(id);

            if (known) {
                return known;
            }

            const material = new MeshStandardMaterial({
                color: FLOOR_MATERIALS.find((one) => one.id === id)!.colour,
                roughness: 0.9,
            });

            shown.set(id, material);
            void fetchMaps(id, material);

            return material;
        },
        keepOnly(ids) {
            for (const [id, material] of shown) {
                if (!ids.has(id)) {
                    release(id, material);
                }
            }
        },
        dispose() {
            for (const [id, material] of shown) {
                release(id, material);
            }
        },
    };
}
