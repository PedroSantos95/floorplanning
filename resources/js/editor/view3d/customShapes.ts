import type { BufferGeometry } from 'three';
import type { CustomModel } from '../model/customModel.ts';
import { buildPartsModel } from './partsModel.ts';

export type CustomShapes = {
    /** Nothing when the parts give no shape. */
    get: (model: CustomModel) => BufferGeometry | undefined;
    dispose: () => void;
};

/** Builds each custom model once, however many items show it. */
export function createCustomShapes(): CustomShapes {
    const shapes = new Map<CustomModel, BufferGeometry | undefined>();

    return {
        get(model) {
            if (!shapes.has(model)) {
                shapes.set(model, build(model));
            }

            return shapes.get(model);
        },
        dispose() {
            shapes.forEach((shape) => shape?.dispose());
            shapes.clear();
        },
    };
}

/** One model that fails must not take the whole view along. */
function build(model: CustomModel): BufferGeometry | undefined {
    try {
        return buildPartsModel(model);
    } catch (error) {
        console.error(error);

        return undefined;
    }
}
