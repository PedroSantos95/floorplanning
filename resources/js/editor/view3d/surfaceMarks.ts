import { Group } from 'three';
import type { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import type { Plan } from '../model/plan.ts';
import type { Selected } from '../model/selection.ts';
import { surfaceOutlines } from '../model/surfaceOutlines.ts';
import { millimetresToMetres } from '../model/units.ts';
import { selectionLine } from './itemMarks.ts';

export type SurfaceMarks = {
    readonly object: Group;
    /** Outline the floor of the selected room, or the selected wall face. */
    show: (plan: Plan, selection: readonly Selected[]) => void;
    dispose: () => void;
};

/** Drawn after the rooms, so that no wall cuts into the line. */
const ON_TOP = 9;

/** What shows the selected room or wall face in 3D. */
export function createSurfaceMarks(): SurfaceMarks {
    const object = new Group();
    const material: LineMaterial = selectionLine({ depthTest: false });

    const clear = () => {
        for (const line of object.children as LineSegments2[]) {
            line.geometry.dispose();
        }

        object.clear();
    };

    return {
        object,
        show(plan, selection) {
            clear();

            for (const corners of surfaceOutlines(plan, selection)) {
                const points = corners.map(({ x, y, level }) =>
                    [x, level, y].map(millimetresToMetres),
                );
                const line = new LineSegments2(
                    new LineSegmentsGeometry().setPositions(
                        points.flatMap((point, at) => [
                            ...point,
                            ...points[(at + 1) % points.length],
                        ]),
                    ),
                    material,
                );

                line.renderOrder = ON_TOP;
                object.add(line);
            }
        },
        dispose() {
            clear();
            material.dispose();
        },
    };
}
