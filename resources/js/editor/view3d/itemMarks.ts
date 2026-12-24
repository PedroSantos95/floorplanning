import type { Camera } from 'three';
import {
    BoxGeometry,
    CircleGeometry,
    EdgesGeometry,
    Group,
    Mesh,
    MeshBasicMaterial,
    Vector3,
} from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { bottomOf } from '../model/itemHeight.ts';
import type { Item } from '../model/items.ts';
import type { Plan } from '../model/plan.ts';
import { sizeOf, standLike } from './itemLayer.ts';

/** The colour of a selection on the plan, sky-600. */
const COLOUR = 0x0284c7;

const OUTLINE_PIXELS = 2.5;
const RING_PIXELS = 3;
const KNOB_PIXELS = 8;

/** Between the corners of an item and the ring, in metres. */
const RING_GAP = 0.15;
const SMALLEST_RING = 0.35;
const RING_PARTS = 96;

/** Drawn after everything else. */
const ON_TOP = 10;

export type ItemMarks = {
    readonly object: Group;
    /** Outline these items. A single one gets the ring that turns it. */
    show: (items: readonly Item[], plan: Plan) => void;
    /** The item with the ring, and how high the ring is in millimetres. */
    ring: () => { id: string; level: number } | undefined;
    /** Points along the ring in the scene, the first one at the knob. */
    ringPoints: () => Vector3[];
    /** Keep the knob the same size on the screen, before a frame. */
    follow: (camera: Camera, pixelAt: (point: Vector3) => number) => void;
    dispose: () => void;
};

/**
 * What shows the selected items in 3D: their edges, faint where something is in
 * front of them, and a ring. They are lines and need no extra pass.
 */
export function createItemMarks(): ItemMarks {
    const object = new Group();
    const edges = new EdgesGeometry(new BoxGeometry().translate(0, 0.5, 0));
    const box = new LineSegmentsGeometry().fromEdgesGeometry(edges);
    const circle = new LineSegmentsGeometry().setPositions(
        Array.from({ length: RING_PARTS }, (_, at) => [
            ...onCircle(at),
            ...onCircle(at + 1),
        ]).flat(),
    );
    const lines = {
        visible: selectionLine({}),
        hidden: selectionLine({ depthTest: false, opacity: 0.35 }),
        ring: selectionLine({ depthTest: false, linewidth: RING_PIXELS }),
    };
    const outlines = new Group();
    const turner = new Group();
    const ring = new LineSegments2(circle, lines.ring);
    const knob = new Mesh(
        new CircleGeometry(1, 24),
        new MeshBasicMaterial({
            color: COLOUR,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            fog: false,
            toneMapped: false,
        }),
    );
    let turned: { id: string; level: number } | undefined;

    ring.renderOrder = ON_TOP;
    knob.renderOrder = ON_TOP + 1;
    turner.add(ring, knob);
    turner.visible = false;
    object.add(outlines, turner);

    const outline = () => {
        const group = new Group();

        for (const material of [lines.hidden, lines.visible]) {
            const mesh = new LineSegments2(box, material);

            mesh.renderOrder = ON_TOP;
            group.add(mesh);
        }

        return group;
    };

    return {
        object,
        show(items, plan) {
            while (outlines.children.length > items.length) {
                outlines.children.at(-1)!.removeFromParent();
            }

            items.forEach((item, at) => {
                const group = outlines.children[at] ?? outline();

                outlines.add(group);
                group.scale.copy(sizeOf(item));
                standLike(group, item, bottomOf(plan, item));
            });

            const [only] = items;

            turner.visible = items.length === 1;
            turned = undefined;

            if (turner.visible) {
                const level = bottomOf(plan, only);
                const { x, z } = sizeOf(only);
                const radius = Math.max(
                    Math.hypot(x, z) / 2 + RING_GAP,
                    SMALLEST_RING,
                );

                turned = { id: only.id, level };
                ring.scale.set(radius, 1, radius);
                // Behind the item, like the handle on the plan.
                knob.position.set(0, 0, -radius);
                standLike(turner, only, level);
            }
        },
        ring: () => turned,
        ringPoints: () =>
            Array.from({ length: RING_PARTS }, (_, at) =>
                new Vector3(...onCircle(at)).applyMatrix4(ring.matrixWorld),
            ),
        follow(camera, pixelAt) {
            if (turner.visible) {
                const place = knob.getWorldPosition(new Vector3());

                knob.scale.setScalar(KNOB_PIXELS * pixelAt(place));
                knob.quaternion
                    .copy(turner.quaternion)
                    .invert()
                    .multiply(camera.quaternion);
            }
        },
        dispose() {
            edges.dispose();
            box.dispose();
            circle.dispose();
            knob.geometry.dispose();
            knob.material.dispose();
            Object.values(lines).forEach((material) => material.dispose());
        },
    };
}

/** The material of a line around something that is selected. */
export function selectionLine(
    options: ConstructorParameters<typeof LineMaterial>[0],
): LineMaterial {
    return new LineMaterial({
        color: COLOUR,
        linewidth: OUTLINE_PIXELS,
        transparent: true,
        depthWrite: false,
        fog: false,
        toneMapped: false,
        ...options,
    });
}

/** A point on a circle of one metre, starting at the back. */
function onCircle(at: number): [number, number, number] {
    const angle = (at / RING_PARTS) * 2 * Math.PI;

    return [Math.sin(angle), 0, -Math.cos(angle)];
}
