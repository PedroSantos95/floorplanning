<script setup lang="ts">
import {
    Check,
    Copy,
    FlipHorizontal2,
    FlipVertical2,
    Minus,
    RotateCcw,
    RotateCw,
    Trash2,
} from '@lucide/vue';
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
    formatCentimetres,
    formatDegrees,
    formatDistance,
    formatExactLength,
    formatRoundLength,
} from '@/editor/format';
import LampPanel from '@/editor/LampPanel.vue';
import MeasureField from '@/editor/MeasureField.vue';
import { distance } from '@/editor/model/geometry';
import { ITEM_AXES } from '@/editor/model/itemSize';
import limits from '@/editor/model/limits.json';
import { lengthOf } from '@/editor/model/measurements';
import type { View } from '@/editor/model/viewport';
import { toScreen } from '@/editor/model/viewport';
import ItemProduct from '@/editor/view2d/tools/ItemProduct.vue';
import MovingEndButton from '@/editor/view2d/tools/MovingEndButton.vue';
import type { SelectTool } from '@/editor/view2d/tools/selectTool';
import { t } from '@/lib/i18n';

const { tool, view } = defineProps<{ tool: SelectTool; view: View }>();

const emit = defineEmits<{
    /** The keyboard goes back to the plan. */
    done: [];
}>();

const count = computed(() => tool.walls.value.length);

const length = computed(() => {
    const segment = tool.segment.value;

    return segment
        ? formatExactLength(Math.round(distance(segment.start, segment.end)))
        : '';
});

/** The value all walls share, or nothing. */
function shared(size: 'thickness' | 'height', format: (mm: number) => string) {
    const values = new Set(tool.walls.value.map((wall) => wall[size]));

    return values.size === 1 ? format([...values][0]) : '';
}

const thickness = computed(() => shared('thickness', formatRoundLength));
const height = computed(() => shared('height', formatExactLength));

const openings = computed(() => tool.openings.value);

const openingsTitle = computed(() =>
    openings.value.length === 1
        ? t(`editor.selected_${openings.value[0].type}`)
        : t('editor.selected_openings', { count: openings.value.length }),
);

/** The height above the floor is a choice for windows only. */
const openingFields = computed(() =>
    [
        { size: 'width', name: t('editor.width') } as const,
        { size: 'height', name: t('editor.height') } as const,
        { size: 'sill', name: t('editor.sill') } as const,
    ]
        .filter(
            ({ size }) =>
                size !== 'sill' ||
                openings.value.every(({ type }) => type === 'window'),
        )
        .map((field) => {
            const values = new Set(
                openings.value.map((opening) => opening[field.size]),
            );

            return {
                ...field,
                value:
                    values.size === 1 ? formatExactLength([...values][0]) : '',
            };
        }),
);

const areDoors = computed(() =>
    openings.value.every(({ type }) => type === 'door'),
);

const measurements = computed(() => tool.measurements.value);

const measurementsTitle = computed(() =>
    measurements.value.length === 1
        ? t('editor.selected_measurement', {
              length: formatDistance(lengthOf(measurements.value[0])),
          })
        : t('editor.selected_measurements', {
              count: measurements.value.length,
          }),
);

const items = computed(() => tool.items.value);

const itemsTitle = computed(() =>
    items.value.length === 1
        ? tool.nameOf(items.value[0])
        : t('editor.selected_items', { count: items.value.length }),
);

/** The place is typed for one item only. */
const placementFields = computed(() => {
    const [item] = items.value;

    return items.value.length === 1
        ? [
              {
                  field: 'x',
                  name: t('editor.item_x'),
                  hint: t('editor.item_x_hint'),
                  value: formatExactLength(item.x),
              } as const,
              {
                  field: 'y',
                  name: t('editor.item_y'),
                  hint: t('editor.item_y_hint'),
                  value: formatExactLength(item.y),
              } as const,
              {
                  field: 'rotation',
                  name: t('editor.item_rotation'),
                  hint: t('editor.item_rotation_hint'),
                  value: formatDegrees(item.rotation),
              } as const,
          ]
        : [];
});

/** The size on each axis, when all selected items have the same. */
const sizeFields = computed(() =>
    ITEM_AXES.map((axis) => {
        const values = new Set(items.value.map((item) => item[axis]));

        return {
            axis,
            name: t(`editor.${axis}`),
            value: values.size === 1 ? formatCentimetres([...values][0]) : '',
        };
    }),
);

/** Something typed for one selection must not end up in the next one. */
const itemsKey = computed(() => items.value.map(({ id }) => id).join());

const typingAt = computed(() => {
    const at = tool.typingAt.value && toScreen(view, tool.typingAt.value);

    return at && { left: `${at.x}px`, top: `${at.y}px` };
});

const naming = computed(() => {
    const room = tool.namedRoom.value;
    // The label can stand aside from its usual place.
    const at = tool.namingAt.value && toScreen(view, tool.namingAt.value);

    return (
        room &&
        at && {
            name: room.details?.name ?? '',
            style: { left: `${at.x}px`, top: `${at.y}px` },
        }
    );
});

function stopTyping() {
    tool.stopTyping();
    emit('done');
}

function flip(what: 'hinge' | 'swing') {
    tool.flipDoors(what);
    emit('done');
}

/** Each item goes back to its own size, that of its product if it has one. */
const resetLabel = computed(() =>
    items.value.every((item) => tool.productOf(item))
        ? t('editor.reset_product_size')
        : t('editor.reset_size'),
);

const product = computed(() =>
    items.value.length === 1 ? tool.productOf(items.value[0]) : undefined,
);

const customModelState = computed(
    () => product.value && tool.customModels.stateOf(product.value),
);

const showsCustomModel = computed(
    () => tool.models.customOf?.(items.value[0]) !== undefined,
);

function buildCustomModel() {
    if (product.value) {
        void tool.customModels.build(items.value[0], product.value);
    }
}

function showCustomModel() {
    tool.showCustomModel();
    emit('done');
}

function changeModel(modelId: string) {
    tool.changeModel(modelId);
    emit('done');
}

function change(action: 'turn' | 'duplicate' | 'resetSize') {
    tool[action]();
    emit('done');
}

function remove() {
    tool.remove();
    emit('done');
}
</script>

<template>
    <div
        v-if="typingAt && count === 1"
        :key="tool.walls.value[0].id"
        :style="typingAt"
        class="absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-0.5 rounded-md border bg-background p-0.5 shadow-md"
    >
        <MeasureField
            :value="length"
            :apply="tool.setLength"
            focused
            :aria-label="t('editor.length')"
            data-test="typed-length"
            class="w-22"
            @done="stopTyping"
            @left="tool.stopTyping"
        />
        <MovingEndButton :tool="tool" data-test="typed-length-end" />
    </div>

    <div
        v-if="naming"
        :style="naming.style"
        class="absolute w-44 -translate-x-1/2 -translate-y-1/2 rounded-md border bg-background p-0.5 shadow-md"
    >
        <MeasureField
            :value="naming.name"
            :apply="tool.setRoomName"
            focused
            :aria-label="t('editor.room_name')"
            :placeholder="t('editor.room_name')"
            :maxlength="limits.roomName"
            data-test="room-name"
            @done="stopTyping"
            @left="tool.stopTyping"
        />
    </div>

    <section
        v-if="
            count > 0 ||
            openings.length > 0 ||
            items.length > 0 ||
            measurements.length > 0
        "
        :aria-label="t('editor.selection')"
        data-test="selection-panel"
        class="absolute top-3 right-3 grid max-h-[max(16rem,calc(100%-9rem))] w-64 [scrollbar-width:thin] gap-3 overflow-y-auto rounded-lg border bg-background p-3 text-sm shadow-sm @max-[75rem]:top-16 @max-[75rem]:max-h-[max(16rem,calc(100%-12.25rem))] @max-3xl:left-3 @max-3xl:max-h-[max(16rem,calc(100%-16.75rem))] @max-3xl:w-auto @md:@max-3xl:grid-cols-2 dark:scheme-dark"
    >
        <template v-if="count > 0">
            <h2 class="font-medium">
                {{
                    count === 1
                        ? t('editor.selected_wall')
                        : t('editor.selected_walls', { count })
                }}
            </h2>
            <div
                v-if="count === 1"
                class="grid grid-cols-[1fr_8rem] items-center gap-2"
            >
                <Label for="wall-length">{{ t('editor.length') }}</Label>
                <div class="flex items-center gap-0.5">
                    <MeasureField
                        id="wall-length"
                        :value="length"
                        :apply="tool.setLength"
                        data-test="length-field"
                        @focus="tool.marksEnd.value = true"
                        @left="tool.marksEnd.value = false"
                        @done="emit('done')"
                    />
                    <MovingEndButton :tool="tool" data-test="length-end" />
                </div>
            </div>
            <div class="grid grid-cols-[1fr_8rem] items-center gap-2">
                <Label for="wall-thickness">{{ t('editor.thickness') }}</Label>
                <MeasureField
                    id="wall-thickness"
                    :value="thickness"
                    :apply="tool.setThickness"
                    :placeholder="t('editor.mixed')"
                    data-test="thickness-field"
                    @done="emit('done')"
                />
            </div>
            <div class="grid grid-cols-[1fr_8rem] items-center gap-2">
                <Label for="wall-height">{{ t('editor.height') }}</Label>
                <MeasureField
                    id="wall-height"
                    :value="height"
                    :apply="tool.setHeight"
                    :placeholder="t('editor.mixed')"
                    data-test="height-field"
                    @done="emit('done')"
                />
            </div>
        </template>
        <template v-if="openings.length > 0">
            <h2 class="font-medium" data-test="openings-title">
                {{ openingsTitle }}
            </h2>
            <div
                v-for="{ size, name, value } in openingFields"
                :key="size"
                class="grid grid-cols-[1fr_8rem] items-center gap-2"
            >
                <Label :for="`opening-${size}`">{{ name }}</Label>
                <MeasureField
                    :id="`opening-${size}`"
                    :value="value"
                    :apply="(text) => tool.setOpening(size, text)"
                    :placeholder="t('editor.mixed')"
                    :data-test="`opening-${size}`"
                    @done="emit('done')"
                />
            </div>
            <div v-if="areDoors" class="grid grid-cols-2 gap-2">
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-test="flip-hinge"
                    @click="flip('hinge')"
                >
                    <FlipHorizontal2 />
                    {{ t('editor.flip_hinge') }}
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-test="flip-swing"
                    @click="flip('swing')"
                >
                    <FlipVertical2 />
                    {{ t('editor.flip_swing') }}
                </Button>
            </div>
        </template>
        <template v-if="items.length > 0">
            <!-- The name of a product stands beside its photo. -->
            <h2
                class="font-medium"
                :class="{
                    'sr-only': items.length === 1 && tool.productOf(items[0]),
                }"
                data-test="items-title"
            >
                {{ itemsTitle }}
            </h2>
            <ItemProduct
                v-if="items.length === 1 && items[0].productId !== undefined"
                :key="items[0].id"
                :item="items[0]"
                :product="product"
                :models="tool.choices"
                :custom="customModelState"
                :shows-custom="showsCustomModel"
                @change="changeModel"
                @show-custom="showCustomModel"
                @build="buildCustomModel"
            />
            <LampPanel
                v-if="tool.lamps.value.length > 0"
                :lamps="tool.lamps.value"
                class="border-b pb-3 @max-3xl:col-span-full"
                @change="tool.setLight"
                @done="emit('done')"
            />
            <!-- Beside each other, to leave more of the plan. -->
            <div
                v-if="items.length === 1"
                class="grid grid-cols-3 gap-1.5 @max-3xl:col-span-full"
            >
                <div
                    v-for="{ field, name, hint, value } in placementFields"
                    :key="field"
                    class="grid gap-1.5"
                >
                    <Label :for="`item-${field}`" :title="hint">{{
                        name
                    }}</Label>
                    <MeasureField
                        :id="`item-${field}`"
                        :key="items[0].id"
                        :value="value"
                        :apply="(text) => tool.setPlacement(field, text)"
                        :title="hint"
                        :data-test="`item-${field}`"
                        class="px-1.5"
                        @done="emit('done')"
                    />
                </div>
            </div>
            <div class="grid grid-cols-3 gap-1.5 @max-3xl:col-span-full">
                <div
                    v-for="{ axis, name, value } in sizeFields"
                    :key="axis"
                    class="grid gap-1.5"
                >
                    <Label :for="`item-${axis}`">{{ name }}</Label>
                    <MeasureField
                        :id="`item-${axis}`"
                        :key="itemsKey"
                        :value="value"
                        :apply="(text) => tool.setItemSize(axis, text)"
                        :placeholder="t('editor.mixed')"
                        :data-test="`item-${axis}`"
                        class="px-1.5"
                        @done="emit('done')"
                    />
                </div>
            </div>
            <div class="flex items-center gap-2">
                <Checkbox
                    id="keep-proportions"
                    :model-value="tool.keepsProportions.value"
                    data-test="keep-proportions"
                    @update:model-value="
                        (keeps) => tool.keepProportions(keeps === true)
                    "
                >
                    <Minus
                        v-if="tool.keepsProportions.value === 'indeterminate'"
                        class="size-3.5"
                    />
                    <Check v-else class="size-3.5" />
                </Checkbox>
                <Label for="keep-proportions">{{
                    t('editor.keep_proportions')
                }}</Label>
            </div>
            <Button
                type="button"
                variant="outline"
                size="sm"
                :disabled="tool.hasOwnSize.value"
                data-test="reset-size"
                @click="change('resetSize')"
            >
                <RotateCcw />
                {{ resetLabel }}
            </Button>
            <div class="grid grid-cols-2 gap-2">
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    :title="t('editor.turn_keys')"
                    data-test="turn-items"
                    @click="change('turn')"
                >
                    <RotateCw />
                    {{ t('editor.turn') }}
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    :title="t('editor.duplicate_keys')"
                    data-test="duplicate-items"
                    @click="change('duplicate')"
                >
                    <Copy />
                    {{ t('editor.duplicate') }}
                </Button>
            </div>
        </template>
        <h2
            v-if="measurements.length > 0"
            class="font-medium"
            data-test="measurements-title"
        >
            {{ measurementsTitle }}
        </h2>
        <Button
            type="button"
            variant="outline"
            size="sm"
            data-test="delete-selection"
            @click="remove"
        >
            <Trash2 />
            {{ t('editor.delete') }}
        </Button>
    </section>
</template>
