<script setup lang="ts">
import { DoorOpen, Footprints, Maximize, Ruler, Sun, X } from '@lucide/vue';
import { useLocalStorage } from '@vueuse/core';
import {
    computed,
    onBeforeUnmount,
    onMounted,
    shallowRef,
    useTemplateRef,
    watch,
} from 'vue';
import { toast } from 'vue-sonner';
import EyeHeightPanel from '@/editor/EyeHeightPanel.vue';
import { isForeignKey } from '@/editor/keyboard';
import type { LibraryDrag, LibraryDrags } from '@/editor/libraryDrag';
import type { Point } from '@/editor/model/geometry';
import type { LibraryModel } from '@/editor/model/library';
import { idsOf } from '@/editor/model/selection';
import { EYE_HEIGHT_PRESETS } from '@/editor/model/walkSettings';
import { randomId } from '@/editor/model/walls';
import type { HomeStore } from '@/editor/store/homeStore';
import type { WalkSettingsStore } from '@/editor/store/walkSettings';
import { itemRefusedText } from '@/editor/view2d/tools/itemTexts';
import type { ToolHint } from '@/editor/view2d/tools/tool';
import SunPanel from '@/editor/SunPanel.vue';
import ToolbarButton from '@/editor/ToolbarButton.vue';
import type { HomeScene } from '@/editor/view3d/homeScene';
import { createHomeScene } from '@/editor/view3d/homeScene';
import { createItemTool } from '@/editor/view3d/itemTool';
import ViewMessage from '@/editor/view3d/ViewMessage.vue';
import { t } from '@/lib/i18n';

const {
    store,
    walkSettings,
    library,
    libraryDrags,
    visible,
    alone = false,
} = defineProps<{
    store: HomeStore;
    walkSettings: WalkSettingsStore;
    library: LibraryModel[];
    /** Models that are dragged out of the library can be dropped here. */
    libraryDrags: LibraryDrags;
    /** Nothing is drawn while the view is hidden. */
    visible: boolean;
    /** The plan is hidden and leaves its keys to this view. */
    alone?: boolean;
}>();

const emit = defineEmits<{
    /** Gives the keyboard back to the plan. */
    done: [];
    /** An item was picked here. */
    select: [];
}>();

const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const eyeHeights = useTemplateRef('eyeHeights');
const hasFailed = shallowRef(false);

/** While choosing, the next click on the floor is where the walk starts. */
const phase = shallowRef<'orbit' | 'choosing' | 'walking'>('orbit');
/** The settings that are open beside the view. */
const panel = shallowRef<'eyeHeights' | 'sun'>();
const problem = shallowRef<string>();

const { eyeHeight, preset } = walkSettings;

/** Belongs to this computer and not to the home, so undo leaves it alone. */
const showsShadows = useLocalStorage('editor.shadows', true);

function toggle(next: 'eyeHeights' | 'sun') {
    panel.value = panel.value === next ? undefined : next;
}

// A plain variable on purpose. Three.js objects never go into Vue state.
let scene: HomeScene | undefined;

onMounted(() => {
    try {
        scene = createHomeScene(canvas.value!, {
            read: () => ({ plan: store.plan.value, items: store.items.value }),
            library,
            onWalkEnd,
            onModelProblem: () => toast.error(t('editor.view3d_model_failed')),
        });
        scene.walk.setEyeHeight(eyeHeight.value);
        scene.setShadows(showsShadows.value);
        scene.items.select(selectedIds.value);
        scene.setVisible(visible);
        stopAccepting = libraryDrags.accept(dropTarget);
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
watch(showsShadows, (shown) => scene?.setShadows(shown));
watch(eyeHeight, (height) => scene?.walk.setEyeHeight(height));
watch(
    () => visible,
    (isVisible) => {
        if (!isVisible) {
            tool.cancel();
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
    stopAccepting?.();
    scene?.dispose();
});

// Items

const tool = createItemTool(
    store,
    {
        pick: (x, y) => scene?.items.pick(x, y),
        placeAt: (x, y, level) => scene?.items.placeAt(x, y, level),
    },
    new Map(library.map((model) => [model.id, model])),
);

const { isBusy, hovered } = tool;

// A copy can be ready, and is opened then, in the middle of a drag.
watch(() => store.variants.current.value.id, tool.cancel);

const selectedIds = computed(() => idsOf(store.selection.value, 'item'));

watch(selectedIds, (ids) => scene?.items.select(ids));
watch(isBusy, (held) => scene?.items.holdCamera(held), { flush: 'sync' });

const dropTarget = {
    element: () =>
        phase.value === 'walking'
            ? null
            : (canvas.value?.parentElement ?? null),
    drop,
};

/** What a drop would add now. Without an item the pointer is not on the floor. */
const dropping = computed(() => {
    const drag = libraryDrags.current.value;

    return drag?.over === dropTarget ? { item: itemUnder(drag) } : undefined;
});

watch(
    () => dropping.value?.item,
    (item) => scene?.items.showNew(item),
);

watch(libraryDrags.current, (drag) => {
    if (!drag) {
        tool.endDrop();
    }
});

function itemUnder({ model, clientX: x, clientY: y, alt }: LibraryDrag) {
    // The plan can change below a drag, so this has to follow it.
    return tool.itemUnder(model, { x, y, alt });
}

function drop(drag: LibraryDrag) {
    const item = itemUnder(drag);

    if (!item) {
        return;
    }

    leave();
    emit('select');

    const refused = store.itemActions.place({ ...item, id: randomId() });

    if (refused) {
        toast.error(itemRefusedText(refused));
    }
}

let stopAccepting: (() => void) | undefined;

function readPointer(event: PointerEvent) {
    return {
        x: event.clientX,
        y: event.clientY,
        alt: event.altKey,
        shift: event.shiftKey,
    };
}

function onPointerMove(event: PointerEvent) {
    // Otherwise the button is held for the camera or for the library.
    if (phase.value === 'orbit' && (isBusy.value || event.buttons === 0)) {
        tool.pointerMove(readPointer(event));
    }
}

function onPointerUp(event: PointerEvent) {
    if (phase.value === 'orbit' && event.button === 0) {
        tool.pointerUp(readPointer(event));
    }
}

/** Keys while the view is seen from outside. */
function onOrbitKeyDown(event: KeyboardEvent) {
    if (isBusy.value) {
        // Nothing else may change the home in the middle of a drag.
        event.preventDefault();
        event.stopPropagation();

        if (
            event.key === 'Escape' ||
            ((event.ctrlKey || event.metaKey) &&
                event.key.toLowerCase() === 'z')
        ) {
            tool.cancel();
        } else if (event.key === 'Alt') {
            tool.setAlt(true);
        }
    } else if (alone && visible && !isForeignKey(event)) {
        if (tool.keyDown(event)) {
            event.preventDefault();
            event.stopPropagation();
        }
    }
}

const cursor = computed(() => {
    if (phase.value === 'choosing') {
        return 'cursor-crosshair';
    }

    if (isBusy.value || dropping.value) {
        return 'cursor-grabbing';
    }

    return hovered.value === 'item'
        ? 'cursor-move'
        : hovered.value === 'ring'
          ? 'cursor-pointer'
          : 'cursor-grab active:cursor-grabbing';
});

function reset() {
    scene?.resetCamera();
    emit('done');
}

// Walking

const HINT_MS = 6000;

const isHintShown = shallowRef(true);
let hintTimer: ReturnType<typeof setTimeout> | undefined;

const hint = computed((): ToolHint => {
    if (problem.value) {
        return { text: problem.value, isProblem: true };
    }

    if (dropping.value) {
        return {
            text: dropping.value.item
                ? t('editor.item_dropping')
                : t('editor.view3d_no_floor'),
        };
    }

    return (
        (phase.value === 'orbit' ? tool.hint.value : undefined) ?? {
            text: t(`walk.hint_${phase.value}`),
        }
    );
});

// Not the object, which is a new one for every step of a drag.
const hintText = computed(() => hint.value.text);
const hintIsProblem = computed(() => hint.value.isProblem === true);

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

function onPointerDown(event: PointerEvent) {
    pressedAt = { x: event.clientX, y: event.clientY };

    if (phase.value !== 'orbit' || event.button !== 0) {
        return;
    }

    // This comes before the camera, which stays where it is while it is held.
    if (tool.pointerDown(readPointer(event))) {
        canvas.value?.setPointerCapture(event.pointerId);
        emit('select');
    }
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
    if (phase.value === 'orbit') {
        onOrbitKeyDown(event);

        return;
    }

    if (isForeignKey(event)) {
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

    if (event.key === 'Alt' && isBusy.value) {
        event.preventDefault();
        tool.setAlt(false);
    }
}

/** The keys are let go somewhere else after switching windows. */
function onBlur() {
    scene?.walk.releaseKeys();
    tool.setAlt(false);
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
            :class="cursor"
            @pointerdown.capture="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="tool.cancel"
            @pointerleave="tool.pointerLeave"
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
                        :icon="Sun"
                        :name="t('sun.title')"
                        labelled
                        :aria-pressed="panel === 'sun'"
                        data-test="sun"
                        @click="toggle('sun')"
                    />
                    <ToolbarButton
                        :icon="Ruler"
                        :name="t('walk.settings')"
                        :aria-pressed="panel === 'eyeHeights'"
                        data-test="eye-heights"
                        @click="toggle('eyeHeights')"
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
                v-if="phase !== 'orbit' || panel === 'eyeHeights'"
                ref="eyeHeights"
                :store="walkSettings"
                :shows-keys="phase === 'walking'"
                class="w-60 rounded-lg border bg-background p-3 shadow-sm"
                @done="giveKeysBack"
            />
            <SunPanel
                v-else-if="panel === 'sun'"
                v-model:shadows="showsShadows"
                :store="store"
                class="w-60 rounded-lg border bg-background p-3 shadow-sm"
                @done="emit('done')"
            />
        </div>
        <Transition
            leave-active-class="transition-opacity duration-1000"
            leave-to-class="opacity-0"
        >
            <p
                v-if="isHintShown"
                :role="hintIsProblem ? 'alert' : 'status'"
                data-test="view3d-hint"
                class="pointer-events-none absolute bottom-3 left-1/2 w-max max-w-[90%] -translate-x-1/2 rounded-md border bg-background px-3 py-1.5 text-center text-sm shadow-sm"
                :class="
                    hintIsProblem ? 'border-destructive text-destructive' : ''
                "
            >
                {{ hintText }}
            </p>
        </Transition>
    </template>
</template>
