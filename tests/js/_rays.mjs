import { DoubleSide, Group, Raycaster, Vector3 } from 'three';
import { sunDirection } from '../../resources/js/editor/model/sun.ts';
import { createMaterials } from '../../resources/js/editor/view3d/materials.ts';
import { createOpeningLayer } from '../../resources/js/editor/view3d/openingLayer.ts';
import { createRoofLayer } from '../../resources/js/editor/view3d/roofLayer.ts';
import { createWallLayer } from '../../resources/js/editor/view3d/wallLayer.ts';
import { COLOURS } from './plans.mjs';

/**
 * Whether the sun reaches a point in a home, by the shapes that throw a shadow
 * in the 3D view. `x`, `y` and `height` are in millimetres.
 */
export function sunlight(plan) {
    const materials = createMaterials();
    const content = new Group();
    const casters = [];
    const ray = new Raycaster();

    for (const material of Object.values(materials)) {
        material.side = DoubleSide;
    }

    for (const create of [
        createWallLayer,
        createOpeningLayer,
        createRoofLayer,
    ]) {
        const layer = create(materials, () => {});

        layer.update({ plan, items: [], settings: COLOURS });
        content.add(layer.object);
    }

    content.updateMatrixWorld(true);
    content.traverse((object) => object.castShadow && casters.push(object));

    return (position, northDeg, { x, y, height }) => {
        const towards = sunDirection(position, northDeg);

        ray.set(
            new Vector3(x, height, y).divideScalar(1000),
            new Vector3(towards.x, towards.up, towards.y),
        );

        return ray.intersectObjects(casters, false).length === 0;
    };
}
