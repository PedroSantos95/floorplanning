<script setup lang="ts">
import { DoorOpen, Footprints, Maximize, Ruler, X } from '@lucide/vue';
import {
    computed,
    onBeforeUnmount,
    onMounted,
    shallowRef,
    useTemplateRef,
    watch,
} from 'vue';
import EyeHeightPanel from '@/editor/EyeHeightPanel.vue';
import { isForeignKey } from '@/editor/keyboard';
import type { Point } from '@/editor/model/geometry';
import { EYE_HEIGHT_PRESETS } from '@/editor/model/walkSettings';
import type { HomeStore } from '@/editor/store/homeStore';
import type { WalkSettingsStore } from '@/editor/store/walkSettings';
import ToolbarButton from '@/editor/ToolbarButton.vue';
import type { HomeScene } from '@/editor/view3d/homeScene';
import { createHomeScene } from '@/editor/view3d/homeScene';
import ViewMessage from '@/editor/view3d/ViewMessage.vue';
import { t } from '@/lib/i18n';

const { store, walkSettings, visible } = defineProps<{
    store: HomeStore;
    walkSettings: WalkSettingsStore;
    /** Nothing is drawn while the view is hidden. */
    visible: boolean;
}>();

/** Gives the keyboard back to the plan. */
const emit = defineEmits<{ done: [] }>();

const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const eyeHeights = useTemplateRef('eyeHeights');
const hasFailed = shallowRef(false);

/** While choosing, the next click on the floor is where the walk starts. */
const phase = shallowRef<'orbit' | 'choosing' | 'walking'>('orbit');
const showsEyeHeights = shallowRef(false);
const problem = shallowRef<string>();

const { eyeHeight, preset } = walkSettings;

// A plain variable on purpose. Three.js objects never go into Vue state.
let scene: HomeScene | undefined;

onMounted(() => {
    try {
        scene = createHomeScene(
            canvas.value!,
            () => ({ plan: store.plan.value, items: store.items.value }),
            onWalkEnd,
        );
        scene.walk.setEyeHeight(eyeHeight.value);
        scene.setVisible(visible);
    } catch (error) {
        console.error(error);
        hasFailed.value = true;
    }

    // Before the plan gets them, which listens on the window too.
    window.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('keyup', onKeyUp, { capture: true });
    window.addEventListener('blur', onBlur);
});

watch([store.plan, store.items], () => scene?.refresh(), { flush: 'sync' });
watch(eyeHeight, (height) => scene?.walk.setEyeHeight(height));
watch(
    () => visible,
    (isVisible) => {
        if (!isVisible) {
            leave();
        }

        scene?.setVisible(isVisible);
    },
);

onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeyDown, { capture: true });
    window.removeEventListener('keyup', onKeyUp, { capture: true });
    window.removeEventListener('blur', onBlur);
    clearTimeout(hintTimer);
    scene?.dispose();
});

function reset() {
    scene?.resetCamera();
    emit('done');
}

// Walking

const HINT_MS = 6000;

const isHintShown = shallowRef(true);
let hintTimer: ReturnType<typeof setTimeout> | undefined;

const hint = computed(() => problem.value ?? t(`walk.hint_${phase.value}`));

const hasDoor = computed(() =>
    store.plan.value.openings.some(({ type }) => type === 'door'),
);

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
    const answer = await scene?.walk.start(point);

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

function onWalkEnd() {
    clearTimeout(hintTimer);
    isHintShown.value = true;
    phase.value = 'orbit';
    emit('done');
}

/** Go back to the orbit view, from walking or from choosing a place. */
function leave() {
    scene?.walk.stop();

    if (phase.value === 'choosing') {
        phase.value = 'orbit';
        problem.value = undefined;
        emit('done');
    }
}

function giveKeysBack() {
    if (phase.value === 'orbit') {
        emit('done');
    } else {
        focusView();
    }
}

/** A drag that turns the camera ends with a click too. */
const CLICK_PIXELS = 4;

let pressedAt: Point = { x: 0, y: 0 };

function onPointerDown({ clientX, clientY }: PointerEvent) {
    pressedAt = { x: clientX, y: clientY };
}

function onClick({ clientX, clientY }: MouseEvent) {
    if (
        phase.value !== 'choosing' ||
        Math.hypot(clientX - pressedAt.x, clientY - pressedAt.y) > CLICK_PIXELS
    ) {
        return;
    }

    const point = scene?.floorAt(clientX, clientY);

    if (point) {
        void start(point);
    } else {
        problem.value = t('walk.not_the_floor');
    }
}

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
        return;
    }

    event.stopPropagation();

    if (useWalkingKey(event)) {
        event.preventDefault();
    }
}

/** Returns true when the key was used. */
function useWalkingKey(event: KeyboardEvent): boolean {
    if (scene?.walk.keyDown(event)) {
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

    if (picked) {
        preset.value = picked;

        return true;
    }

    if (event.key.toLowerCase() === 'e') {
        scene?.walk.releaseKeys();
        eyeHeights.value?.focusEyeHeight();

        return true;
    }

    // These would leave the page or press something that has the focus.
    return [' ', 'Alt', 'Backspace'].includes(event.key);
}

function onKeyUp(event: KeyboardEvent) {
    scene?.walk.keyUp(event);
}

/** The keys are let go somewhere else after switching windows. */
function onBlur() {
    scene?.walk.releaseKeys();
}
</script>

<template>
    <ViewMessage
        v-if="hasFailed"
        :text="t('editor.view3d_unavailable')"
        is-problem
    />
    <template v-else>
        <canvas
            ref="canvas"
            role="img"
            tabindex="-1"
            :aria-label="t('editor.view3d')"
            data-test="view3d"
            :data-phase="phase"
            class="absolute inset-0 size-full touch-none outline-none"
            :class="
                phase === 'choosing'
                    ? 'cursor-crosshair'
                    : 'cursor-grab active:cursor-grabbing'
            "
            @pointerdown="onPointerDown"
            @click="onClick"
        ></canvas>
        <div
            class="pointer-events-none absolute top-3 right-3 grid justify-items-end gap-2 *:pointer-events-auto"
        >
            <div
                v-if="phase !== 'walking'"
                class="flex items-center gap-1 rounded-lg border bg-background p-1 shadow-sm"
            >
                <template v-if="phase === 'choosing'">
                    <ToolbarButton
                        :icon="DoorOpen"
                        :name="
                            hasDoor ? t('walk.at_door') : t('walk.in_middle')
                        "
                        labelled
                        data-test="walk-start"
                        @click="start()"
                    />
                    <ToolbarButton
                        :icon="X"
                        :name="t('common.cancel')"
                        data-test="walk-cancel"
                        @click="leave"
                    />
                </template>
                <template v-else>
                    <ToolbarButton
                        :icon="Footprints"
                        :name="t('walk.walk')"
                        labelled
                        data-test="walk"
                        @click="choose"
                    />
                    <ToolbarButton
                        :icon="Ruler"
                        :name="t('walk.settings')"
                        :aria-pressed="showsEyeHeights"
                        data-test="eye-heights"
                        @click="showsEyeHeights = !showsEyeHeights"
                    />
                    <ToolbarButton
                        :icon="Maximize"
                        :name="t('editor.view3d_reset')"
                        data-test="view3d-reset"
                        @click="reset"
                    />
                </template>
            </div>
            <EyeHeightPanel
                v-if="phase !== 'orbit' || showsEyeHeights"
                ref="eyeHeights"
                :store="walkSettings"
                :shows-keys="phase === 'walking'"
                class="w-60 rounded-lg border bg-background p-3 shadow-sm"
                @done="giveKeysBack"
            />
        </div>
        <Transition
            leave-active-class="transition-opacity duration-1000"
            leave-to-class="opacity-0"
        >
            <p
                v-if="isHintShown"
                :role="problem ? 'alert' : 'status'"
                data-test="view3d-hint"
                class="pointer-events-none absolute bottom-3 left-1/2 w-max max-w-[90%] -translate-x-1/2 rounded-md border bg-background px-3 py-1.5 text-center text-sm shadow-sm"
                :class="problem ? 'border-destructive text-destructive' : ''"
            >
                {{ hint }}
            </p>
        </Transition>
    </template>
</template>
