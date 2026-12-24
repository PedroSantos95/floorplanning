import { floorsOf } from '../model/floors.ts';
import { PLAIN } from '../model/paint.ts';
import { createFlatLayer } from './flatLayer.ts';
import { createFloorMaterials } from './floorMaterials.ts';
import type { CreateLayer } from './layer.ts';

/** Every piece of floor, with the material of its room. */
export const createFloorLayer: CreateLayer = ({ floor }, onChange) => {
    const textured = createFloorMaterials({ onLoad: onChange });
    const used = new Set<string>();
    const layer = createFlatLayer(
        ({ plan }) =>
            floorsOf(plan).map(({ look, ...flat }) => {
                used.add(look.material);

                return {
                    ...flat,
                    height: 0,
                    facing: 'up',
                    look,
                    material:
                        look.material === PLAIN
                            ? floor
                            : textured.get(look.material),
                };
            }),
        // Nothing lies below it.
        { castShadow: false, receiveShadow: true, name: 'floor' },
    );

    return {
        ...layer,
        update(home) {
            used.clear();
            layer.update(home);
            textured.keepOnly(used);
        },
        dispose() {
            layer.dispose();
            textured.dispose();
        },
    };
};
