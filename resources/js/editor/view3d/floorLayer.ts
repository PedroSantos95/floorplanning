import { floorsOf } from '../model/floors.ts';
import { createFlatLayer } from './flatLayer.ts';
import type { CreateLayer } from './layer.ts';

/** Every piece of floor. */
export const createFloorLayer: CreateLayer = ({ floor }) =>
    createFlatLayer(
        floor,
        ({ plan }) =>
            floorsOf(plan).map((flat) => ({
                ...flat,
                height: 0,
                facing: 'up',
            })),
        // Nothing lies below it.
        { castShadow: false, receiveShadow: true },
    );
