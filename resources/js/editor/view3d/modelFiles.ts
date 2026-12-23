import type { Material, Object3D } from 'three';
import { Mesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { LibraryModel } from '../model/library.ts';
import { THROWS_SHADOW } from './materials.ts';

export type ModelFiles = {
    /**
     * The shape of a model, which starts to load when it is first asked for.
     * Nothing while it loads or when it cannot be loaded. Show a `clone()`: it
     * shares the geometry and the materials with all others.
     */
    get: (modelId: string) => Object3D | undefined;
    /** Release every shape, also one that is still on its way. */
    dispose: () => void;
};

const loadFile = async (url: string): Promise<Object3D> =>
    (await new GLTFLoader().loadAsync(url)).scene;

/** Downloads and reads each model file once, however many items show it. */
export function createModelFiles({
    library,
    onLoad,
    onFail,
    load = loadFile,
}: {
    library: readonly Pick<LibraryModel, 'id' | 'modelUrl'>[];
    onLoad: () => void;
    /** Called once, however many files cannot be loaded. */
    onFail: () => void;
    load?: (url: string) => Promise<Object3D>;
}): ModelFiles {
    const urls = new Map(library.map(({ id, modelUrl }) => [id, modelUrl]));
    const shapes = new Map<string, Object3D | undefined>();
    let hasFailed = false;
    let isDisposed = false;

    const fetchShape = async (modelId: string) => {
        try {
            const url = urls.get(modelId);

            if (!url) {
                throw new Error(`The library has no model ${modelId}.`);
            }

            const shape = await load(url);

            if (isDisposed) {
                release(shape);

                return;
            }

            prepare(shape);
            shapes.set(modelId, shape);
        } catch (error) {
            if (isDisposed) {
                return;
            }

            console.error(error);

            if (!hasFailed) {
                hasFailed = true;
                onFail();
            }

            return;
        }

        onLoad();
    };

    return {
        get(modelId) {
            if (!shapes.has(modelId)) {
                shapes.set(modelId, undefined);
                void fetchShape(modelId);
            }

            return shapes.get(modelId);
        },
        dispose() {
            isDisposed = true;
            shapes.forEach((shape) => shape && release(shape));
            shapes.clear();
        },
    };
}

function meshesOf(shape: Object3D): Mesh[] {
    const meshes: Mesh[] = [];

    shape.traverse((part) => {
        if (part instanceof Mesh) {
            meshes.push(part);
        }
    });

    return meshes;
}

function materialsOf({ material }: Mesh): Material[] {
    return Array.isArray(material) ? material : [material];
}

function prepare(shape: Object3D): void {
    for (const mesh of meshesOf(shape)) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        materialsOf(mesh).forEach((material) =>
            Object.assign(material, THROWS_SHADOW),
        );
    }
}

function release(shape: Object3D): void {
    for (const mesh of meshesOf(shape)) {
        mesh.geometry.dispose();

        for (const material of materialsOf(mesh)) {
            Object.values(material).forEach((value) => {
                if (value?.isTexture) {
                    value.dispose();
                }
            });
            material.dispose();
        }
    }
}
