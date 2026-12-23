import { Euler, PerspectiveCamera } from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import type { Point } from '../model/geometry.ts';
import { scale } from '../model/geometry.ts';
import type { Plan } from '../model/plan.ts';
import { millimetresToMetres } from '../model/units.ts';
import type { WalkStart } from '../model/walking.ts';
import {
    FAST_WALKING_SPEED,
    placeToStand,
    walk,
    WALKING_SPEED,
    wayOf,
} from '../model/walking.ts';

/** From top to bottom, in degrees. */
const FIELD_OF_VIEW = 70;

/** A longer gap between two frames, such as in a hidden tab, counts as this. */
const LONGEST_FRAME_MS = 250;

/** How near to straight up and straight down one can look, in radians. */
const STEEPEST = 0.05;

/** By the place of the key, so that they lie together on every keyboard. */
const FORWARD = ['KeyW', 'ArrowUp'];
const BACK = ['KeyS', 'ArrowDown'];
const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
const FAST = ['ShiftLeft', 'ShiftRight'];
const KEYS = [FORWARD, BACK, LEFT, RIGHT, FAST].flat();

/**
 * - `refused`: the browser did not give the pointer.
 * - `no_place`: there is no place to stand nearby.
 */
export type WalkAnswer = 'walking' | 'refused' | 'no_place';

export type WalkCamera = {
    readonly camera: PerspectiveCamera;
    readonly isWalking: () => boolean;
    /** Must be called from a click or a key, or the browser refuses. */
    start: (start: WalkStart) => Promise<WalkAnswer>;
    stop: () => void;
    setPlan: (plan: Plan) => void;
    /** In millimetres. */
    setEyeHeight: (eyeHeight: number) => void;
    /** Returns true when the key is used for walking. */
    keyDown: (event: KeyboardEvent) => boolean;
    keyUp: (event: KeyboardEvent) => void;
    /** Stand still, whatever keys are held. */
    releaseKeys: () => void;
    /** Walk on until now. `time` is in milliseconds. */
    step: (time: number) => void;
    /** How far away one can see, in metres. */
    setFar: (far: number) => void;
    resize: (width: number, height: number) => void;
    dispose: () => void;
};

/**
 * The camera of someone who walks through the home. The mouse looks around
 * while the browser holds the pointer. When it lets go for any reason, such as
 * Escape or another window, the walk ends.
 */
export function createWalkCamera(
    element: HTMLElement,
    onEnd: () => void,
): WalkCamera {
    const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.05);
    const controls = new PointerLockControls(camera, element);
    const held = new Set<string>();
    const turn = new Euler();
    let plan: Plan;
    let at: Point = { x: 0, y: 0 };
    let eyeHeight = 0;
    let lastStep: number | undefined;
    let isWanted = false;
    let isWalking = false;

    controls.minPolarAngle = STEEPEST;
    controls.maxPolarAngle = Math.PI - STEEPEST;

    const stop = () => {
        isWanted = false;

        if (isWalking) {
            isWalking = false;
            held.clear();
            controls.unlock();
            onEnd();
        }
    };

    controls.addEventListener('unlock', stop);

    const isHeld = (keys: string[]) => keys.some((key) => held.has(key));
    const pull = (towards: string[], away: string[]) =>
        Number(isHeld(towards)) - Number(isHeld(away));

    const placeCamera = () =>
        camera.position.set(
            millimetresToMetres(at.x),
            millimetresToMetres(eyeHeight),
            millimetresToMetres(at.y),
        );

    return {
        camera,
        isWalking: () => isWalking,
        async start({ point, facing }) {
            isWanted = true;

            if (!(await lockPointer(element))) {
                isWanted = false;

                return 'refused';
            }

            const place = placeToStand(plan, point);

            // The view may be gone by the time the browser answers.
            if (!isWanted || !place) {
                isWanted = false;
                controls.unlock();

                return 'no_place';
            }

            isWalking = true;
            lastStep = undefined;
            at = place;
            camera.rotation.set(0, Math.atan2(-facing.x, -facing.y), 0, 'YXZ');
            placeCamera();

            return 'walking';
        },
        stop,
        setPlan(next) {
            plan = next;

            if (!isWalking) {
                return;
            }

            // An undone change can put a wall where the walker stands.
            const place = placeToStand(plan, at);

            if (place) {
                at = place;
                placeCamera();
            } else {
                stop();
            }
        },
        setEyeHeight(next) {
            eyeHeight = next;
            placeCamera();
        },
        keyDown({ code }) {
            if (!KEYS.includes(code)) {
                return false;
            }

            held.add(code);

            return true;
        },
        keyUp({ code }) {
            held.delete(code);
        },
        releaseKeys: () => held.clear(),
        step(time) {
            const elapsed = Math.min(
                LONGEST_FRAME_MS,
                time - (lastStep ?? time),
            );
            const { y } = turn.setFromQuaternion(camera.quaternion, 'YXZ');
            const way = wayOf(
                { x: -Math.sin(y), y: -Math.cos(y) },
                pull(FORWARD, BACK),
                pull(RIGHT, LEFT),
            );
            const speed = isHeld(FAST) ? FAST_WALKING_SPEED : WALKING_SPEED;

            lastStep = time;
            at = walk(plan, at, scale(way, (speed * elapsed) / 1000));
            placeCamera();
        },
        setFar(far) {
            camera.far = far;
            camera.updateProjectionMatrix();
        },
        resize(width, height) {
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
        },
        dispose() {
            stop();
            controls.dispose();
        },
    };
}

/** Browsers answer with an event, and the newer ones also with a promise. */
function lockPointer(element: HTMLElement): Promise<boolean> {
    const page = element.ownerDocument;

    return new Promise((resolve) => {
        const settle = () => {
            page.removeEventListener('pointerlockchange', settle);
            page.removeEventListener('pointerlockerror', settle);
            resolve(page.pointerLockElement === element);
        };

        page.addEventListener('pointerlockchange', settle);
        page.addEventListener('pointerlockerror', settle);
        // A refusal rejects. Without this it would show up as an error.
        (async () => element.requestPointerLock())().catch(settle);
    });
}
