import type { Box3 } from 'three';
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import type { CameraLink, CameraPose } from './cameraLink.ts';

const FIELD_OF_VIEW = 45;

/** From where the whole home is shown: above the lower side of the plan. */
const FIRST_LOOK = new Vector3(0.3, 1.1, 1).normalize();

/** Room around the home when all of it is shown. */
const MARGIN = 1.2;

/** Almost level with the ground, so the camera never goes below it. */
const LOWEST_ANGLE = MathUtils.degToRad(88);

export type OrbitCamera = {
    readonly camera: PerspectiveCamera;
    /** How far the camera can go away from what it looks at. */
    readonly reach: () => number;
    /** Tell where the home is now. */
    setHome: (home: Box3) => void;
    resize: (width: number, height: number) => void;
    /** Show the whole home. */
    reset: () => void;
    setEnabled: (enabled: boolean) => void;
    dispose: () => void;
};

/**
 * A camera that turns around the home: the left button turns, the right one
 * moves over the ground and the wheel zooms. Until the user takes it over, it
 * steps back when the home no longer fits in view. With a `link` it moves
 * together with the other cameras of that link.
 */
export function createOrbitCamera(
    element: HTMLElement,
    home: Box3,
    onChange: () => void,
    link?: CameraLink,
): OrbitCamera {
    const camera = new PerspectiveCamera(FIELD_OF_VIEW);
    const controls = new OrbitControls(camera, element);
    let bounds = home;
    let isTakenOver = false;
    let isFollowing = false;
    let linked: ReturnType<CameraLink['join']> | undefined;

    controls.screenSpacePanning = false;
    controls.maxPolarAngle = LOWEST_ANGLE;
    controls.minDistance = 1;

    // Far away less precision is needed close to the camera.
    const adjustDepth = () => {
        camera.near = Math.max(0.05, controls.getDistance() / 100);
        camera.far = controls.maxDistance * 8;
        camera.updateProjectionMatrix();
    };

    controls.addEventListener('start', () => (isTakenOver = true));
    controls.addEventListener('change', () => {
        adjustDepth();
        onChange();
        tell();
    });

    /** Let the other cameras of the link come along. */
    const tell = () => {
        if (!isFollowing) {
            linked?.moved({
                position: camera.position.toArray(),
                target: controls.target.toArray(),
                isTakenOver,
            });
        }
    };

    const follow = (pose: CameraPose) => {
        isFollowing = true;
        ({ isTakenOver } = pose);
        controls.target.fromArray(pose.target);
        camera.position.fromArray(pose.position);
        controls.maxDistance = Infinity;
        controls.update();
        allowReach();
        isFollowing = false;
        onChange();
    };

    const allowReach = () => {
        controls.maxDistance = Math.max(
            controls.getDistance(),
            4 * distanceToSee(bounds, camera),
        );
        adjustDepth();
    };

    const reset = () => {
        isTakenOver = false;
        bounds.getCenter(controls.target);
        controls.maxDistance = Infinity;
        camera.position
            .copy(FIRST_LOOK)
            .multiplyScalar(MARGIN * distanceToSee(bounds, camera))
            .add(controls.target);
        controls.update();
        allowReach();
        onChange();
        tell();
    };

    reset();
    linked = link?.join(follow);

    return {
        camera,
        reach: () => controls.maxDistance,
        setHome(next) {
            bounds = next;

            if (!isTakenOver && !isInView(bounds, camera)) {
                reset();
            } else {
                allowReach();
            }
        },
        resize(width, height) {
            camera.aspect = width / height;
            camera.updateProjectionMatrix();

            if (!isTakenOver) {
                reset();
            }
        },
        reset,
        setEnabled(enabled) {
            controls.enabled = enabled;
        },
        dispose() {
            linked?.leave();
            controls.dispose();
        },
    };
}

function cornersOf({ min, max }: Box3): Vector3[] {
    return [min.x, max.x].flatMap((x) =>
        [min.y, max.y].flatMap((y) =>
            [min.z, max.z].map((z) => new Vector3(x, y, z)),
        ),
    );
}

/** How far from its centre the camera sees the whole box from the first look. */
function distanceToSee(box: Box3, { aspect }: PerspectiveCamera): number {
    const centre = box.getCenter(new Vector3());
    const right = new Vector3(0, 1, 0).cross(FIRST_LOOK).normalize();
    const up = FIRST_LOOK.clone().cross(right);
    const height = Math.tan(MathUtils.degToRad(FIELD_OF_VIEW / 2));

    return Math.max(
        ...cornersOf(box).map((corner) => {
            const from = corner.sub(centre);

            return (
                from.dot(FIRST_LOOK) +
                Math.max(
                    Math.abs(from.dot(up)) / height,
                    Math.abs(from.dot(right)) / (height * aspect),
                )
            );
        }),
    );
}

function isInView(box: Box3, camera: PerspectiveCamera): boolean {
    camera.updateMatrixWorld();

    return cornersOf(box).every((corner) => {
        const { x, y, z } = corner.project(camera);

        return Math.abs(x) <= 1 && Math.abs(y) <= 1 && z <= 1;
    });
}
