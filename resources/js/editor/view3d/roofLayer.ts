import { BufferGeometry, Float32BufferAttribute, Group, Mesh } from 'three';
import { roofsOf, roofStepsOf } from '../model/roofs.ts';
import { millimetresToMetres } from '../model/units.ts';
import { createFlatLayer } from './flatLayer.ts';
import type { CreateLayer } from './layer.ts';

/** Keeps the sun out of the rooms from above. It is never seen. */
export const createRoofLayer: CreateLayer = (materials) => {
    const flats = createFlatLayer(
        ({ plan }) =>
            roofsOf(plan).map((flat) => ({
                ...flat,
                facing: 'down',
                material: materials.roof,
            })),
        { castShadow: true, receiveShadow: false, name: 'roof' },
    );
    const steps = new Mesh(new BufferGeometry(), materials.roof);

    steps.castShadow = true;

    return {
        object: new Group().add(flats.object, steps),
        isMerged: true,
        update(documents) {
            flats.update(documents);

            const positions = roofStepsOf(documents.plan).flatMap(
                ({ line, bottom, top }) =>
                    line.slice(1).flatMap((end, at) => {
                        const start = line[at];

                        return [
                            [start.x, bottom, start.y],
                            [end.x, bottom, end.y],
                            [end.x, top, end.y],
                            [start.x, bottom, start.y],
                            [end.x, top, end.y],
                            [start.x, top, start.y],
                        ].flat();
                    }),
            );

            steps.geometry.dispose();
            steps.geometry = new BufferGeometry().setAttribute(
                'position',
                new Float32BufferAttribute(
                    positions.map(millimetresToMetres),
                    3,
                ),
            );
            steps.visible = positions.length > 0;
        },
        dispose() {
            flats.dispose();
            steps.geometry.dispose();
        },
    };
};
