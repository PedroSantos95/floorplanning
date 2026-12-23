import { BoxGeometry, Group, Mesh } from 'three';
import type { OpeningBox } from '../model/openingBoxes.ts';
import { openingBoxes } from '../model/openingBoxes.ts';
import { millimetresToMetres } from '../model/units.ts';
import type { CreateLayer } from './layer.ts';

/** Open doors and the panes of windows, all made from one box. */
export const createOpeningLayer: CreateLayer = (materials) => {
    const object = new Group();
    const box = new BoxGeometry();
    const shown = new Map<string, { key: string; group: Group }>();

    const toMesh = (part: OpeningBox) => {
        const { kind, centre, along, length, thickness, bottom, top } = part;
        const mesh = new Mesh(box, materials[kind]);

        // Light goes through the glass.
        mesh.castShadow = kind !== 'pane';
        mesh.receiveShadow = kind !== 'pane';
        mesh.scale.set(
            millimetresToMetres(length),
            millimetresToMetres(top - bottom),
            millimetresToMetres(thickness),
        );
        mesh.position.set(
            millimetresToMetres(centre.x),
            millimetresToMetres((bottom + top) / 2),
            millimetresToMetres(centre.y),
        );
        mesh.rotation.y = Math.atan2(-along.y, along.x);

        return mesh;
    };

    return {
        object,
        isMerged: true,
        update({ plan }) {
            const gone = new Set(shown.keys());

            for (const opening of plan.openings) {
                const boxes = openingBoxes(plan, opening);
                const key = JSON.stringify(boxes);
                const before = shown.get(opening.id);

                gone.delete(opening.id);

                if (before?.key === key) {
                    continue;
                }

                before?.group.removeFromParent();

                const group = new Group();

                group.add(...boxes.map(toMesh));
                object.add(group);
                shown.set(opening.id, { key, group });
            }

            for (const id of gone) {
                shown.get(id)?.group.removeFromParent();
                shown.delete(id);
            }
        },
        dispose() {
            box.dispose();
        },
    };
};
