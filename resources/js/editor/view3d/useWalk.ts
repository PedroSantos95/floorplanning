import type { ShallowRef } from 'vue';
import {
    computed,
    onBeforeUnmount,
    onMounted,
    shallowReadonly,
    shallowRef,
    watch,
} from 'vue';
import { isForeignKey } from '@/editor/keyboard';
import type { Point } from '@/editor/model/geometry';
import { EYE_HEIGHT_PRESETS } from '@/editor/model/walkSettings';
import type { WalkHeights } from '@/editor/store/walkHeights';
import type { HomeScene } from '@/editor/view3d/homeScene';
import { t } from '@/lib/i18n';

/** While choosing, the next click on the floor is where the walk starts. */
export type WalkPhase = 'orbit' | 'choosing' | 'walking';

const HINT_MS = 6000;

/** A drag that turns the camera ends with a click too. */
const CLICK_PIXELS = 4;

/**
 * Walking in a 3D view: choosing where to start, the keys and the hints. The
 * component passes on the events of its canvas and the end of a walk, and shows
 * what this returns. It changes nothing in the home.
 */
export function useWalk({
    scene,
    canvas,
    heights,
    focusEyeHeight,
    onDone,
}: {
    /** There is none before the view is on the page, or without WebGL. */
    scene: () => HomeScene | undefined;
    canvas: Readonly<ShallowRef<HTMLCanvasElement | null>>;
    heights?: WalkHeights;
    /** Put the cursor in the field for the eye height. */
    focusEyeHeight: () => void;
    /** The home is seen from outside again. */
    onDone: () => void;
}) {
    const phase = shallowRef<WalkPhase>('orbit');
    const problem = shallowRef<string>();
    const isHintShown = shallowRef(true);
    let hintTimer: ReturnType<typeof setTimeout> | undefined;
    let pressedAt: Point = { x: 0, y: 0 };

    onMounted(() => window.addEventListener('blur', releaseKeys));
    onBeforeUnmount(() => {
        window.removeEventListener('blur', releaseKeys);
        clearTimeout(hintTimer);
    });

    if (heights) {
        watch(heights.eyeHeight, setEyeHeight);
    }

    /** Call this for a new scene too. */
    function setEyeHeight() {
        if (heights) {
            scene()?.walk.setEyeHeight(heights.eyeHeight.value);
        }
    }

    /** The keys are let go somewhere else after switching windows. */
    function releaseKeys() {
        scene()?.walk.releaseKeys();
    }

    function focusView() {
        canvas.value?.focus({ preventScroll: true });
    }

    function choose() {
        problem.value = undefined;
        phase.value = 'choosing';
        focusView();
    }

    /** Start at a point of the plan, or at the first door. */
    async function start(point?: Point) {
        const answer = await scene()?.walk.start(point);

        if (phase.value !== 'choosing' || !answer) {
            return;
        }

        if (answer !== 'walking') {
            problem.value = t(`walk.${answer}`);

            return;
        }

        phase.value = 'walking';
        problem.value = undefined;
        focusView();
        hintTimer = setTimeout(() => (isHintShown.value = false), HINT_MS);
    }

    /** For `onWalkEnd` of the scene. */
    function onWalkEnd() {
        clearTimeout(hintTimer);
        isHintShown.value = true;
        phase.value = 'orbit';
        onDone();
    }

    /** Go back to the orbit view, from walking or from choosing a place. */
    function leave() {
        scene()?.walk.stop();

        if (phase.value === 'choosing') {
            phase.value = 'orbit';
            problem.value = undefined;
            onDone();
        }
    }

    function giveKeysBack() {
        if (phase.value === 'orbit') {
            onDone();
        } else {
            focusView();
        }
    }

    function onPointerDown({ clientX: x, clientY: y }: PointerEvent) {
        pressedAt = { x, y };
    }

    function onClick({ clientX, clientY }: MouseEvent) {
        if (
            phase.value !== 'choosing' ||
            Math.hypot(clientX - pressedAt.x, clientY - pressedAt.y) >
                CLICK_PIXELS
        ) {
            return;
        }

        const point = scene()?.floorAt(clientX, clientY);

        if (point) {
            void start(point);
        } else {
            problem.value = t('walk.not_the_floor');
        }
    }

    /** For every key on the window. Does nothing while seen from outside. */
    function onKeyDown(event: KeyboardEvent) {
        if (phase.value === 'orbit' || isForeignKey(event)) {
            return;
        }

        if (phase.value === 'choosing') {
            if (event.key === 'Enter') {
                void start();
            } else if (event.key === 'Escape') {
                leave();
            } else {
                return;
            }

            event.preventDefault();
            event.stopPropagation();

            return;
        }

        // Undo and redo go on to the plan. The walker makes way for a wall.
        if (event.ctrlKey || event.metaKey) {
            if (!['z', 'y'].includes(event.key.toLowerCase())) {
                event.stopPropagation();
            }

            return;
        }

        event.stopPropagation();

        if (useWalkingKey(event)) {
            event.preventDefault();
        }
    }

    /** Returns true when the key was used. */
    function useWalkingKey(event: KeyboardEvent): boolean {
        if (scene()?.walk.keyDown(event)) {
            return true;
        }

        // Browsers that hold the pointer keep Escape and just let go of it.
        if (event.key === 'Escape') {
            leave();

            return true;
        }

        // By the place of the key: on some keyboards digits need Shift.
        const digit = /^(?:Digit|Numpad)(\d)$/.exec(event.code)?.[1];
        const picked = EYE_HEIGHT_PRESETS[Number(digit) - 1];

        if (picked && heights) {
            heights.preset.value = picked;

            return true;
        }

        if (event.key.toLowerCase() === 'e') {
            releaseKeys();
            focusEyeHeight();

            return true;
        }

        // These would leave the page or press something that has the focus.
        return [' ', 'Alt', 'Backspace'].includes(event.key);
    }

    function onKeyUp(event: KeyboardEvent) {
        scene()?.walk.keyUp(event);
    }

    return {
        phase: shallowReadonly(phase),
        /** Why the walk could not start. */
        problem: shallowReadonly(problem),
        /** What to do now, for when there is nothing else to say. */
        hint: computed(() => t(`walk.hint_${phase.value}`)),
        /** It goes away a while after the walk has started. */
        isHintShown: shallowReadonly(isHintShown),
        setEyeHeight,
        choose,
        start,
        leave,
        giveKeysBack,
        onWalkEnd,
        onPointerDown,
        onClick,
        onKeyDown,
        onKeyUp,
    };
}
