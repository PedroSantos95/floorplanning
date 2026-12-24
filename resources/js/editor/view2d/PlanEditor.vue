<script setup lang="ts">
import { Magnet, Maximize, Redo2, Undo2 } from '@lucide/vue';
import {
    computed,
    onBeforeUnmount,
    onMounted,
    shallowRef,
    useTemplateRef,
    watch,
} from 'vue';
import { toast } from 'vue-sonner';
import { formatArea } from '@/editor/format';
import { isForeignKey } from '@/editor/keyboard';
import type { LibraryDrag, LibraryDrags } from '@/editor/libraryDrag';
import { withCustomModels } from '@/editor/model/customModel';
import { footprintOf } from '@/editor/model/footprint';
import type { Bounds, Point } from '@/editor/model/geometry';
import { boundsOf, roundPoint, subtract } from '@/editor/model/geometry';
import type { Item } from '@/editor/model/items';
import type { LibraryModel } from '@/editor/model/library';
import { measurementsOf } from '@/editor/model/measurements';
import type { HomeSettings } from '@/editor/model/plan';
import { imageCorners } from '@/editor/model/planImage';
import type { ItemLooks } from '@/editor/model/productItem';
import { roomsOf, totalArea } from '@/editor/model/rooms';
import { idsOf } from '@/editor/model/selection';
import type { SnappedItem } from '@/editor/model/snapItem';
import { snapItem } from '@/editor/model/snapItem';
import type { Snap } from '@/editor/model/snapping';
import { toPlan } from '@/editor/model/viewport';
import { randomId } from '@/editor/model/walls';
import type { CustomModels } from '@/editor/store/customModels';
import type { PlanDetection } from '@/editor/store/detection';
import type { HomeStore } from '@/editor/store/homeStore';
import ToolbarButton from '@/editor/ToolbarButton.vue';
import DetectionCard from '@/editor/view2d/DetectionCard.vue';
import DetectionLayer from '@/editor/view2d/DetectionLayer.vue';
import ItemLayer from '@/editor/view2d/ItemLayer.vue';
import NorthDial from '@/editor/view2d/NorthDial.vue';
import PlanDrawing from '@/editor/view2d/PlanDrawing.vue';
import ScaleBar from '@/editor/view2d/ScaleBar.vue';
import SnapMarker from '@/editor/view2d/SnapMarker.vue';
import {
    IMAGE_TOOL,
    SELECT_TOOL,
    TOOLS,
    WALL_TOOL,
} from '@/editor/view2d/tools';
import { itemRefusedText } from '@/editor/view2d/tools/itemTexts';
import type { PlanPointer, ToolDefinition } from '@/editor/view2d/tools/tool';
import { SNAP_PIXELS } from '@/editor/view2d/tools/wallTool';
import PaintPanel from '@/editor/PaintPanel.vue';
import { useViewport, wheelFactor } from '@/editor/view2d/useViewport';
import WarningLayer from '@/editor/view2d/WarningLayer.vue';
import { t } from '@/lib/i18n';

const {
    store,
    settings,
    detection,
    customModels,
    library,
    looks,
    libraryDrags,
    visible = true,
    paused = false,
    showsWarnings = true,
    showsReach = false,
    showsPaint = true,
} = defineProps<{
    /** Off while the 3D view beside it has the panel to paint a room. */
    showsPaint?: boolean;
    store: HomeStore;
    settings: HomeSettings;
    detection: PlanDetection;
    customModels: CustomModels;
    library: LibraryModel[];
    /** The names, colours and photos of the items. */
    looks: ItemLooks;
    /** Models that are dragged out of the library can be dropped here. */
    libraryDrags: LibraryDrags;
    /** While the plan is hidden, only undo and redo work. */
    visible?: boolean;
    /** Something else is shown that cannot be changed, so no key works. */
    paused?: boolean;
    /** Mark on the plan what does not fit. */
    showsWarnings?: boolean;
    /** Shade which floor a person can get to. */
    showsReach?: boolean;
}>();

const surface = useTemplateRef<SVGSVGElement>('surface');
const container = useTemplateRef<HTMLDivElement>('container');
const { items, planImage, canUndo, canRedo, snaps } = store;
const { preview: detected } = detection;

/** The plan that is drawn. The sun and measurements do not make it a new one. */
const plan = store.planShape;

const measurements = computed(() => measurementsOf(store.plan.value));

const selectedMeasurements = computed(() =>
    active.value.definition === SELECT_TOOL
        ? idsOf(store.selection.value, 'measurement')
        : undefined,
);

const models = withCustomModels(library, looks.customOf);

const rooms = computed(() => roomsOf(plan.value));

/** The image under the plan, unless the user has hidden it. */
const shownImage = computed(() =>
    planImage.value?.placement.hidden ? undefined : planImage.value,
);

const { view, target, size, pan, zoom, fit, glide, reveal } = useViewport(
    surface,
    () =>
        boundsOf([
            ...plan.value.vertices,
            ...items.value.flatMap((item) => footprintOf(item)),
            ...(shownImage.value ? imageCorners(shownImage.value) : []),
        ]),
);

/** The address of the image that could not be loaded. */
const failedImage = shallowRef<string>();

/** A hidden plan would be drawn again for every step of a drag in 3D. */
const isDrawn = computed(() => visible && size.value.width > 0);

/** The active tool, made anew every time the user picks one. */
const active = shallowRef(
    start(plan.value.walls.length === 0 ? WALL_TOOL : SELECT_TOOL),
);

function start(definition: ToolDefinition) {
    return {
        definition,
        tool: definition.create({
            store,
            settings,
            detection,
            customModels,
            library: models,
            view: target,
            glide,
            fit,
            centre: () => ({
                x: size.value.width / 2,
                y: size.value.height / 2,
            }),
        }),
    };
}

function pick(definition: ToolDefinition) {
    if (definition !== active.value.definition) {
        active.value = start(definition);
        resendPointer();
    }

    focusPlan();
}

/** Opens the tool anew, and without a scale that begins by asking for it. */
function askScale() {
    active.value = start(IMAGE_TOOL);
    focusPlan();
}

/** Keys such as Space and Enter then work on the plan and not on a button. */
function focusPlan() {
    surface.value?.focus({ preventScroll: true });
}

/**
 * Show the selection with the tool that can, and bring it in view when its
 * bounds are given.
 */
function showSelection(bounds?: Bounds) {
    pick(SELECT_TOOL);

    if (bounds) {
        reveal(bounds);
    }
}

/** The middle of what is in view, or nothing while the plan is hidden. */
function centre(): Point | undefined {
    const { width, height } = size.value;

    return isDrawn.value
        ? toPlan(target.value, { x: width / 2, y: height / 2 })
        : undefined;
}

defineExpose({ focus: focusPlan, showSelection, centre });

// A tool that is hidden halfway, such as in a run of walls, starts again.
watch(
    () => visible,
    (isVisible) => {
        if (!isVisible) {
            last = undefined;
            isSpaceHeld.value = false;
            active.value = start(active.value.definition);
        }
    },
);

// So does one that is in the middle of something in another variant.
watch(
    () => store.variants.current.value.id,
    () => (active.value = start(active.value.definition)),
    { flush: 'sync' },
);

function undo() {
    // What it is about may be the step that is taken back.
    detection.endAdded();

    if (!active.value.tool.undo?.()) {
        store.undo();
    }
}

function redo() {
    if (!active.value.tool.redo?.()) {
        store.redo();
    }
}

const hint = computed(
    () => active.value.tool.hint?.value ?? { text: t('editor.hand_hint') },
);
// Not the object, which is a new one for every step of a drag.
const hintText = computed(() => hint.value.text);
const hintIsProblem = computed(() => hint.value.isProblem === true);

// Pointer

const isSpaceHeld = shallowRef(false);
const pannedFrom = shallowRef<{ pointerId: number; screen: Point }>();

/** The last place of the pointer over the plan, with the real Alt and Shift. */
let last: Omit<PlanPointer, 'plan'> | undefined;
let toolPointerId: number | undefined;

const cursor = computed(() =>
    pannedFrom.value || libraryDrags.current.value
        ? 'grabbing'
        : isSpaceHeld.value
          ? 'grab'
          : (active.value.tool.cursor?.value ?? active.value.definition.cursor),
);

function readPointer(event: PointerEvent): PlanPointer {
    const box = surface.value!.getBoundingClientRect();

    last = {
        screen: { x: event.clientX - box.left, y: event.clientY - box.top },
        alt: event.altKey,
        shift: event.shiftKey,
        time: event.timeStamp,
        label: readLabel(event.target, box),
    };

    return toolPointer(last);
}

/** What a tool gets. Without snapping it is as if Alt is always held. */
function toolPointer(raw: Omit<PlanPointer, 'plan'>): PlanPointer {
    return {
        ...raw,
        alt: raw.alt || !snaps.value,
        plan: toPlan(target.value, raw.screen),
    };
}

function readLabel(target: EventTarget | null, box: DOMRect) {
    const label =
        target instanceof Element &&
        target.closest(
            '[data-length-of], [data-room-label], [data-measurement]',
        );

    if (!label) {
        return undefined;
    }

    const measurementId = label.getAttribute('data-measurement');

    if (measurementId) {
        return { of: 'measurement', id: measurementId } as const;
    }

    const wallId = label.getAttribute('data-length-of');
    const { x, y, width, height } = label.getBoundingClientRect();
    const centre = toPlan(view.value, {
        x: x + width / 2 - box.left,
        y: y + height / 2 - box.top,
    });

    return wallId
        ? ({ of: 'wall', wallId, centre } as const)
        : ({ of: 'room', centre } as const);
}

/** Tell the tool where the pointer is when only the plan or a key has moved. */
function resendPointer() {
    if (last && !pannedFrom.value) {
        active.value.tool.pointerMove?.(toolPointer(last));
    }
}

watch([target, snaps], resendPointer, { flush: 'sync' });

function toggleSnapping() {
    snaps.value = !snaps.value;
}

function onPointerDown(event: PointerEvent) {
    const pointer = readPointer(event);
    const pans =
        event.button === 1 ||
        (event.button === 0 &&
            (isSpaceHeld.value || active.value.definition.pans));

    focusPlan();

    if (pannedFrom.value || toolPointerId !== undefined) {
        return;
    }

    if (pans) {
        surface.value?.setPointerCapture(event.pointerId);
        pannedFrom.value = {
            pointerId: event.pointerId,
            screen: pointer.screen,
        };
    } else if (event.button === 0) {
        surface.value?.setPointerCapture(event.pointerId);
        toolPointerId = event.pointerId;
        active.value.tool.pointerDown?.(pointer);
    }
}

function onPointerMove(event: PointerEvent) {
    // The button is held for a model from the library, not for the tool.
    if (libraryDrags.current.value) {
        return;
    }

    const pointer = readPointer(event);

    if (pannedFrom.value) {
        pan(subtract(pointer.screen, pannedFrom.value.screen));
        pannedFrom.value = { ...pannedFrom.value, screen: pointer.screen };
    } else {
        active.value.tool.pointerMove?.(pointer);
    }
}

function onPointerUp(event: PointerEvent) {
    const pointer = readPointer(event);

    if (pannedFrom.value?.pointerId === event.pointerId) {
        pannedFrom.value = undefined;
        resendPointer();
    } else if (toolPointerId === event.pointerId) {
        toolPointerId = undefined;
        active.value.tool.pointerUp?.(pointer);
    }
}

function onPointerLeave() {
    last = undefined;
    active.value.tool.pointerLeave?.();
}

function onWheel(event: WheelEvent) {
    const box = surface.value!.getBoundingClientRect();

    zoom(
        { x: event.clientX - box.left, y: event.clientY - box.top },
        wheelFactor(event),
    );
}

// Items from the library

const dropTarget = { element: () => container.value, drop };

/** What a drop would add now, at its true size. */
const dropping = computed(() => {
    const drag = libraryDrags.current.value;

    return drag?.over === dropTarget ? itemUnder(drag) : undefined;
});

/** Where the item went last in this drag. */
let lastDrop: { carried: Item; place?: SnappedItem } | undefined;

watch(libraryDrags.current, (drag) => {
    if (!drag) {
        lastDrop = undefined;
    }
});

function itemUnder({ item: carried, clientX, clientY, alt }: LibraryDrag): {
    item: Item;
    snap?: Snap;
} {
    const box = surface.value!.getBoundingClientRect();
    const wanted = {
        ...carried,
        ...toPlan(target.value, {
            x: clientX - box.left,
            y: clientY - box.top,
        }),
    };

    if (alt || !snaps.value) {
        lastDrop = undefined;

        return { item: { ...wanted, ...roundPoint(wanted) } };
    }

    const place = snapItem({
        item: wanted,
        before: lastDrop?.carried === carried ? lastDrop.place : undefined,
        others: { plan: plan.value, items: items.value },
        models,
        tolerance: SNAP_PIXELS / target.value.scale,
    });
    const { x, y, rotation, snap } = place;

    lastDrop = { carried, place };

    return { item: { ...wanted, x, y, rotation }, snap };
}

function drop(drag: LibraryDrag) {
    pick(SELECT_TOOL);

    const refused = store.itemActions.place({
        ...itemUnder(drag).item,
        id: randomId(),
    });

    if (refused) {
        toast.error(itemRefusedText(refused));
    }
}

let stopAccepting: (() => void) | undefined;

onMounted(() => (stopAccepting = libraryDrags.accept(dropTarget)));
onBeforeUnmount(() => stopAccepting?.());

// Keyboard

const SNAP_KEY = 's';

function onKeyDown(event: KeyboardEvent) {
    if (paused || isForeignKey(event)) {
        return;
    }

    if (useKey(event)) {
        event.preventDefault();
    }
}

/** Returns true when the editor used the key. */
function useKey(event: KeyboardEvent): boolean {
    const key = event.key.toLowerCase();

    if (event.ctrlKey || event.metaKey) {
        if (event.altKey) {
            return false;
        }

        if (!['z', 'y'].includes(key)) {
            return (
                (visible && active.value.tool.controlKeyDown?.(key, event)) ||
                false
            );
        }

        if (key === 'y' || event.shiftKey) {
            redo();
        } else {
            undo();
        }

        return true;
    }

    if (!visible) {
        return false;
    }

    if (key === 'alt') {
        // Without this, Windows moves the focus to the browser's menu.
        return holdKey({ alt: true });
    }

    if (key === 'shift') {
        holdKey({ shift: true });

        return false;
    }

    if (key === ' ') {
        isSpaceHeld.value = true;

        return true;
    }

    if (active.value.tool.keyDown?.(event)) {
        return true;
    }

    if (key === 'escape') {
        pick(SELECT_TOOL);

        return true;
    }

    if (key === SNAP_KEY && !event.altKey) {
        toggleSnapping();

        return true;
    }

    const definition = TOOLS.find(({ shortcut }) => shortcut === key);

    if (definition && !event.altKey) {
        pick(definition);

        return true;
    }

    return false;
}

function onKeyUp(event: KeyboardEvent) {
    if (event.key === ' ') {
        isSpaceHeld.value = false;
    } else if (event.key === 'Shift') {
        holdKey({ shift: false });
    } else if (event.key === 'Alt' && holdKey({ alt: false })) {
        event.preventDefault();
    }
}

/** Returns true when the pointer is over the plan. */
function holdKey(keys: { alt?: boolean; shift?: boolean }): boolean {
    if (!last) {
        return false;
    }

    last = { ...last, ...keys };
    resendPointer();

    return true;
}

/** The keys are let go somewhere else after switching windows. */
function onBlur() {
    isSpaceHeld.value = false;
    holdKey({ alt: false, shift: false });
}

onMounted(() => {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
});

onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
});
</script>

<template>
    <div
        ref="container"
        class="@container relative overflow-hidden rounded-xl border bg-background select-none"
    >
        <svg
            ref="surface"
            data-test="plan"
            tabindex="0"
            :aria-label="t('editor.plan')"
            class="absolute inset-0 size-full touch-none outline-none select-none"
            :style="{ cursor }"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
            @pointerleave="onPointerLeave"
            @mousedown.middle.prevent
            @wheel.prevent="onWheel"
        >
            <template v-if="isDrawn">
                <PlanDrawing
                    :plan="plan"
                    :items="items"
                    :image="shownImage"
                    :models="models"
                    :looks="looks"
                    :view="view"
                    :size="size"
                    :clicks-labels="active.definition.clicksLabels"
                    :measurements="measurements"
                    :selected-measurements="selectedMeasurements"
                    :reach="
                        showsReach ? store.fitChecks.reach.value : undefined
                    "
                    @image-loaded="
                        (isLoaded) =>
                            (failedImage = isLoaded
                                ? undefined
                                : shownImage?.url)
                    "
                >
                    <DetectionLayer
                        v-if="detected"
                        :plan="detected.plan"
                        :view="view"
                    />
                </PlanDrawing>
                <component
                    :is="active.definition.overlay"
                    v-if="active.definition.overlay && !dropping"
                    :key="active.definition.id"
                    :tool="active.tool"
                    :view="view"
                    :plan="plan"
                    :items="items"
                />
                <!-- Above the selection, so that it shows during a drag. -->
                <WarningLayer
                    v-if="showsWarnings"
                    :warnings="store.fitChecks.warnings.value"
                    :items="items"
                    :models="models"
                    :view="view"
                />
                <ItemLayer
                    v-if="dropping"
                    :items="[dropping.item]"
                    :models="models"
                    :looks="looks"
                    :view="view"
                    is-new
                />
                <SnapMarker
                    v-if="dropping?.snap"
                    :kind="dropping.snap.kind"
                    :guides="dropping.snap.guides"
                    :point="dropping.snap.point"
                    :view="view"
                />
            </template>
        </svg>

        <div
            v-if="shownImage"
            class="absolute top-16 left-3 flex max-w-72 flex-col items-start gap-2"
        >
            <p
                v-if="failedImage === shownImage.url"
                role="alert"
                data-test="image-failed"
                class="rounded-md border border-destructive bg-background px-3 py-1.5 text-sm text-destructive shadow-sm"
            >
                {{ t('plan_image.not_loaded') }}
            </p>
            <button
                v-else-if="
                    shownImage.placement.mmPerPixel === null &&
                    active.definition !== IMAGE_TOOL
                "
                type="button"
                data-test="image-ask-scale"
                class="rounded-md border border-amber-500 bg-background px-3 py-1.5 text-sm font-medium text-amber-700 shadow-sm dark:text-amber-400"
                @click="askScale"
            >
                {{ t('plan_image.unscaled') }}
            </button>
        </div>

        <DetectionCard
            :detection="detection"
            :has-walls="plan.walls.length > 0"
            :quiet="active.definition === IMAGE_TOOL"
            class="absolute bottom-20 left-1/2 w-max max-w-[62%] -translate-x-1/2 @max-3xl:bottom-28 @max-3xl:max-w-[70%]"
            @added="pick(SELECT_TOOL)"
            @done="focusPlan"
        />

        <component
            :is="active.definition.panel"
            v-if="active.definition.panel && isDrawn"
            :key="active.definition.id"
            :tool="active.tool"
            :view="view"
            @done="focusPlan"
        />

        <PaintPanel
            v-if="showsPaint && active.definition === SELECT_TOOL"
            :store="store"
            class="absolute top-3 right-3 w-64 rounded-lg border bg-background p-3 shadow-sm @max-[75rem]:top-16"
            @done="focusPlan"
        />

        <div
            role="toolbar"
            :aria-label="t('editor.toolbar')"
            class="absolute top-3 left-3 flex items-center gap-1 rounded-lg border bg-background p-1 shadow-sm"
        >
            <ToolbarButton
                v-for="definition in TOOLS"
                :key="definition.id"
                :icon="definition.icon"
                :name="definition.name"
                :shortcut="definition.shortcut.toUpperCase()"
                labelled
                :aria-pressed="definition === active.definition"
                :data-test="`tool-${definition.id}`"
                @click="pick(definition)"
            />
            <span class="mx-1 h-5 border-l" />
            <ToolbarButton
                :icon="Undo2"
                :name="t('editor.undo')"
                :shortcut="t('editor.undo_keys')"
                :disabled="!canUndo"
                data-test="undo"
                @click="(undo(), focusPlan())"
            />
            <ToolbarButton
                :icon="Redo2"
                :name="t('editor.redo')"
                :shortcut="t('editor.redo_keys')"
                :disabled="!canRedo"
                data-test="redo"
                @click="(redo(), focusPlan())"
            />
            <span class="mx-1 h-5 border-l" />
            <ToolbarButton
                :icon="Magnet"
                :name="t('editor.snap')"
                :shortcut="SNAP_KEY.toUpperCase()"
                :aria-pressed="snaps"
                data-test="snap-toggle"
                @click="(toggleSnapping(), focusPlan())"
            />
            <ToolbarButton
                :icon="Maximize"
                :name="t('editor.fit')"
                data-test="fit"
                @click="(fit(), focusPlan())"
            />
        </div>

        <p
            v-if="!dropping"
            :role="hintIsProblem ? 'alert' : 'status'"
            data-test="hint"
            class="pointer-events-none absolute bottom-3 left-1/2 w-max max-w-[60%] -translate-x-1/2 rounded-md border bg-background px-3 py-1.5 text-center text-sm shadow-sm @max-3xl:bottom-14 @max-3xl:max-w-[90%]"
            :class="hintIsProblem ? 'border-destructive text-destructive' : ''"
        >
            {{ hintText }}
        </p>
        <p
            v-else
            role="status"
            data-test="drop-hint"
            class="pointer-events-none absolute bottom-3 left-1/2 w-max max-w-[60%] -translate-x-1/2 rounded-md border bg-background px-3 py-1.5 text-center text-sm shadow-sm"
        >
            {{ t('editor.item_dropping') }}
        </p>

        <p
            v-if="rooms.length > 0"
            data-test="total-area"
            class="pointer-events-none absolute bottom-3 left-3 rounded-md border bg-background px-3 py-1.5 text-sm tabular-nums shadow-sm"
        >
            {{ t('editor.total_area', { area: formatArea(totalArea(plan)) }) }}
        </p>

        <NorthDial
            :store="store"
            class="absolute right-3 bottom-12 @max-3xl:bottom-30"
            @done="focusPlan"
        />

        <ScaleBar :scale="view.scale" class="absolute right-3 bottom-3" />
    </div>
</template>
