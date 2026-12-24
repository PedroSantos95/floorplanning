import { coversOf } from '../model/roofs.ts';
import { createFlatLayer } from './flatLayer.ts';
import type { CreateLayer } from './layer.ts';

/**
 * A shadow is only as sharp as its pixels, so a line of sun as thin as a pixel
 * can fall on the top of a wall right below the roof. The ceiling hangs this
 * much lower and hides it, in millimetres.
 */
const LOWER = 20;

/** The ceiling of every room. See `ceiling` in `materials.ts`. */
export const createCeilingLayer: CreateLayer = ({ ceiling }) =>
    createFlatLayer(
        ({ plan }) =>
            coversOf(plan).map((flat) => ({
                ...flat,
                height: flat.height - LOWER,
                facing: 'down',
                material: ceiling,
            })),
        // `roofLayer.ts` throws the shadow.
        { castShadow: false, receiveShadow: true, name: 'ceiling' },
    );
