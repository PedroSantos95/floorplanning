<script setup lang="ts">
import {
    DoorOpen,
    Footprints,
    Lightbulb,
    LightbulbOff,
    Maximize,
    Palette,
    Ruler,
    Sun,
    X,
} from '@lucide/vue';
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
import LampPanel from '@/editor/LampPanel.vue';
import type { LibraryDrag, LibraryDrags } from '@/editor/libraryDrag';
import { withCustomModels } from '@/editor/model/customModel';
import type { LightSettings } from '@/editor/model/lamps';
import {
    isLamp,
    isLit,
    lampsOnly,
    setLight,
    switchAllLamps,
} from '@/editor/model/lamps';
import type { LibraryModel } from '@/editor/model/library';
import type { ItemLooks } from '@/editor/model/productItem';
import { idsOf } from '@/editor/model/selection';
import { randomId } from '@/editor/model/walls';
import HomeColoursPanel from '@/editor/HomeColoursPanel.vue';
import PaintPanel from '@/editor/PaintPanel.vue';
import type { HomeStore } from '@/editor/store/homeStore';
import type { WalkSettingsStore } from '@/editor/store/walkSettings';
import { itemRefusedText } from '@/editor/view2d/tools/itemTexts';
import type { ToolHint } from '@/editor/view2d/tools/tool';
import SunPanel from '@/editor/SunPanel.vue';
import ToolbarButton from '@/editor/ToolbarButton.vue';
import type { HomeScene } from '@/editor/view3d/homeScene';
import { createHomeScene } from '@/editor/view3d/homeScene';
import { createItemTool } from '@/editor/view3d/itemTool';
import { useWalk } from '@/editor/view3d/useWalk';
import ViewMessage from '@/editor/view3d/ViewMessage.vue';
import { t } from '@/lib/i18n';

const {
    store,
    walkSettings,
    library,
    looks,
    libraryDrags,
    visible,
    alone = false,
} = defineProps<{
    store: HomeStore;
    walkSettings: WalkSettingsStore;
    library: LibraryModel[];
    /** The names, colours and photos of the items. */
    looks: ItemLooks;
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

/** The settings that are open beside the view. */
type PanelName = 'eyeHeights' | 'sun' | 'colours';

const panel = shallowRef<PanelName>();

/** Belongs to this computer and not to the home, so undo leaves it alone. */
const showsShadows = useLocalStorage('editor.shadows', true);

function toggle(next: PanelName) {
    panel.value = panel.value === next ? undefined : next;
}

// A plain variable on purpose. Three.js objects never go into Vue state.
let scene: HomeScene | undefined;

const walk = useWalk({
    scene: () => scene,
    canvas,
    heights: walkSettings,
    focusEyeHeight: () => eyeHeights.value?.focusEyeHeight(),
    onDone: () => emit('done'),
});
const { phase, problem, isHintShown, choose, start, leave, giveKeysBack } =
    walk;

onMounted(() => {
    try {
        scene = createHomeScene(canvas.value!, {
            read: () => ({
                plan: store.plan.value,
                items: store.items.value,
                settings: store.settings.value,
            }),
            library,
            looks,
            onWalkEnd: walk.onWalkEnd,
            onModelProblem: () => toast.error(t('editor.view3d_model_failed')),
        });
        walk.setEyeHeight();
        scene.setShadows(showsShadows.value);
        scene.items.select(store.selection.value);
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

watch([store.plan, store.items, store.settings], () => scene?.refresh(), {
    flush: 'sync',
});
watch(store.products.byId, () => scene?.items.showProducts());
watch(showsShadows, (shown) => scene?.setShadows(shown));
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
    stopAccepting?.();
    scene?.dispose();
});

// Items

const models = withCustomModels(library, looks.customOf);

const tool = createItemTool(
    store,
    {
        pick: (x, y) => scene?.items.pick(x, y),
        placeAt: (x, y, level) => scene?.items.placeAt(x, y, level),
        surfaceAt: (x, y) => scene?.items.surfaceAt(x, y),
    },
    models,
);

const { isBusy, hovered } = tool;

// A copy can be ready, and is opened then, in the middle of a drag.
watch(() => store.variants.current.value.id, tool.cancel);

watch(store.selection, (selection) => {
    scene?.items.select(selection);

    // The panel for its paint takes the place of the one that is open.
    if (selection.some(({ kind }) => kind === 'room' || kind === 'face')) {
        panel.value = undefined;
    }
});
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

function itemUnder({ item, clientX: x, clientY: y, alt }: LibraryDrag) {
    // The plan can change below a drag, so this has to follow it.
    return tool.itemUnder(item, { x, y, alt });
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
        const before = store.selection.value;

        tool.pointerUp(readPointer(event));

        // A room or the face of a wall is selected when the button is let go.
        if (
            store.selection.value !== before &&
            store.selection.value.length > 0
        ) {
            emit('select');
        }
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

// Lamps

const hasLamps = computed(() =>
    store.items.value.some((item) => isLamp(item, models)),
);
const areLampsOn = computed(() =>
    store.items.value.some((item) => isLit(item, models)),
);
const selectedItems = computed(() => idsOf(store.selection.value, 'item'));

/** The selected lamps, when nothing else is selected. */
const lamps = computed(() =>
    lampsOnly(
        store.items.value.filter(({ id }) => selectedItems.value.has(id)),
        models,
    ),
);

function switchLamps() {
    store.run(({ items }) => ({ items: switchAllLamps(items, models) }));
    emit('done');
}

function changeLight(change: Partial<LightSettings>, group?: symbol) {
    store.run(
        ({ items }) => ({
            items: setLight(items, selectedItems.value, models, change),
        }),
        group,
    );
}

// Walking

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
            text: walk.hint.value,
        }
    );
});

// Not the object, which is a new one for every step of a drag.
const hintText = computed(() => hint.value.text);
const hintIsProblem = computed(() => hint.value.isProblem === true);

const hasDoor = computed(() =>
    store.plan.value.openings.some(({ type }) => type === 'door'),
);

function onPointerDown(event: PointerEvent) {
    walk.onPointerDown(event);

    if (phase.value !== 'orbit' || event.button !== 0) {
        return;
    }

    // This comes before the camera, which stays where it is while it is held.
    if (tool.pointerDown(readPointer(event))) {
        canvas.value?.setPointerCapture(event.pointerId);
        emit('select');
    }
}

function onKeyDown(event: KeyboardEvent) {
    if (phase.value === 'orbit') {
        onOrbitKeyDown(event);
    } else {
        walk.onKeyDown(event);
    }
}

function onKeyUp(event: KeyboardEvent) {
    walk.onKeyUp(event);

    if (event.key === 'Alt' && isBusy.value) {
        event.preventDefault();
        tool.setAlt(false);
    }
}

/** The keys are let go somewhere else after switching windows. */
function onBlur() {
    tool.setAlt(false);
}
</script>

<template>
    <template v-if="hasFailed">
        <ViewMessage :text="t('editor.view3d_unavailable')" is-problem />
        <!-- The plan beside it can still select a room. -->
        <PaintPanel
            :store="store"
            class="absolute top-3 right-3 w-60 rounded-lg border bg-background p-3 shadow-sm"
            @done="emit('done')"
        />
    </template>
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
            @click="walk.onClick"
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
                        :icon="areLampsOn ? Lightbulb : LightbulbOff"
                        :name="t('lamp.lamps')"
                        labelled
                        :aria-pressed="areLampsOn"
                        :disabled="!hasLamps"
                        data-test="lamps"
                        @click="switchLamps"
                    />
                    <ToolbarButton
                        :icon="Palette"
                        :name="t('paint.home')"
                        :aria-pressed="panel === 'colours'"
                        data-test="colours"
                        @click="toggle('colours')"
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
            <HomeColoursPanel
                v-else-if="panel === 'colours'"
                :store="store"
                class="w-60 rounded-lg border bg-background p-3 shadow-sm"
                @done="emit('done')"
            />
            <PaintPanel
                v-else
                :store="store"
                class="w-60 rounded-lg border bg-background p-3 shadow-sm"
                @done="emit('done')"
            />
            <!-- Beside the plan, the panel of the plan has it. -->
            <LampPanel
                v-if="alone && phase === 'orbit' && lamps.length > 0"
                :lamps="lamps"
                class="w-60 rounded-lg border bg-background p-3 shadow-sm"
                @change="changeLight"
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
