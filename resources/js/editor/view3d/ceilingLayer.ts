import { ceilingsOf } from '../model/walking.ts';
import { createFlatLayer } from './flatLayer.ts';
import type { CreateLayer } from './layer.ts';

/** The ceiling of every room. See `ceiling` in `materials.ts`. */
export const createCeilingLayer: CreateLayer = ({ ceiling }) =>
    createFlatLayer(ceiling, ({ plan }) =>
        ceilingsOf(plan).map((flat) => ({ ...flat, facing: 'down' })),
    );
