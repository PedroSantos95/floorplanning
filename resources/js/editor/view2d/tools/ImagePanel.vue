<script setup lang="ts">
import {
    Eye,
    EyeOff,
    ImageUp,
    Move,
    Ruler,
    ScanSearch,
    Scaling,
    Trash2,
} from '@lucide/vue';
import type { Component } from 'vue';
import { computed, shallowRef, useTemplateRef, watch } from 'vue';
import AiButton from '@/components/AiButton.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatLength } from '@/editor/format';
import MeasureField from '@/editor/MeasureField.vue';
import limits from '@/editor/model/limits.json';
import type { ImageMode, ImageTool } from '@/editor/view2d/tools/imageTool';
import { t } from '@/lib/i18n';

// Every panel also gets the view, which this one does not need.
defineOptions({ inheritAttrs: false });

const { tool } = defineProps<{ tool: ImageTool }>();

const emit = defineEmits<{
    /** The keyboard goes back to the plan. */
    done: [];
}>();

const image = computed(() => tool.image.value);
const isBusy = computed(() => tool.isBusy.value);
const isHidden = computed(() => image.value?.placement.hidden === true);
const isScaled = computed(() => image.value?.placement.mmPerPixel !== null);

const modes: { mode: ImageMode; icon: Component; name: string }[] = [
    { mode: 'scale', icon: Scaling, name: t('plan_image.set_scale') },
    { mode: 'check', icon: Ruler, name: t('plan_image.check') },
    { mode: 'adjust', icon: Move, name: t('plan_image.adjust') },
];

function toggle(mode: ImageMode) {
    tool.toggle(mode);
    emit('done');
}

const size = computed(() => {
    const { width, height, placement } = image.value!;

    return placement.mmPerPixel === null
        ? undefined
        : t('plan_image.size', {
              width: formatLength(width * placement.mmPerPixel),
              height: formatLength(height * placement.mmPerPixel),
          });
});

// The real distance

const distance = shallowRef('');
const isDistanceWrong = shallowRef(false);
const asksDistance = computed(
    () => tool.mode.value === 'scale' && tool.isLineDone.value,
);

watch(asksDistance, () => {
    distance.value = '';
    isDistanceWrong.value = false;
});

function useDistance() {
    isDistanceWrong.value = !tool.setDistance(distance.value);

    if (!isDistanceWrong.value) {
        emit('done');
    }
}

// Rotation

/** The short way around, such as -1.5 instead of 358.5. */
const rotation = computed(() => {
    const degrees = image.value?.placement.rotation ?? 0;

    return `${degrees > 180 ? Math.round((degrees - 360) * 10) / 10 : degrees}°`;
});

// Detection

const detection = tool.detection;
const asksAgain = shallowRef(false);

function detect(again = false) {
    asksAgain.value = false;
    emit('done');
    void detection.detect(again);
}

// Upload

const input = useTemplateRef<HTMLInputElement>('input');

/** Waits for the user to agree that it replaces the image. */
const replacement = shallowRef<File>();
const asksRemoval = shallowRef(false);

function choose(event: Event) {
    const field = event.target as HTMLInputElement;
    const file = field.files?.[0];

    // The same file can then be chosen again.
    field.value = '';

    if (file && image.value) {
        replacement.value = file;
    } else if (file) {
        void upload(file);
    }
}

async function upload(file: File) {
    replacement.value = undefined;
    emit('done');
    await tool.upload(file);
}

async function remove() {
    asksRemoval.value = false;
    emit('done');
    await tool.removeImage();
}

function setHidden(hidden: boolean) {
    tool.setHidden(hidden);
    emit('done');
}

function fade(event: Event) {
    tool.setOpacity(Number((event.target as HTMLInputElement).value));
}
</script>

<template>
    <section
        :aria-label="t('plan_image.title')"
        data-test="image-panel"
        class="absolute top-3 right-3 grid w-60 gap-3 rounded-lg border bg-background p-3 text-sm shadow-sm @max-[75rem]:top-16"
    >
        <input
            ref="input"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            class="hidden"
            data-test="image-file"
            @change="choose"
        />

        <div class="flex items-center justify-between gap-2">
            <h2 class="font-medium">{{ t('plan_image.title') }}</h2>
            <Badge
                v-if="image && !isScaled"
                variant="outline"
                class="border-amber-500 text-amber-700 dark:text-amber-400"
                data-test="image-unscaled"
            >
                {{ t('plan_image.unscaled') }}
            </Badge>
        </div>

        <template v-if="!image">
            <p class="text-muted-foreground">
                {{ t('plan_image.description') }}
            </p>
            <Button
                type="button"
                size="sm"
                :disabled="isBusy"
                data-test="image-upload"
                @click="input?.click()"
            >
                <ImageUp />
                {{
                    isBusy ? t('plan_image.uploading') : t('plan_image.upload')
                }}
            </Button>
            <p class="text-xs text-muted-foreground">
                {{
                    t('plan_image.accepted', {
                        size: limits.planImageBytes / 1024 / 1024,
                    })
                }}
            </p>
        </template>

        <template v-else>
            <div class="grid gap-1">
                <Button
                    v-for="{ mode, icon, name } in modes"
                    :key="mode"
                    type="button"
                    variant="outline"
                    size="sm"
                    class="justify-start aria-pressed:bg-sky-600 aria-pressed:text-white dark:aria-pressed:bg-sky-600"
                    :aria-pressed="tool.mode.value === mode"
                    :disabled="
                        isBusy || isHidden || (mode === 'check' && !isScaled)
                    "
                    :data-test="`image-${mode}`"
                    @click="toggle(mode)"
                >
                    <component :is="icon" />
                    {{ name }}
                </Button>
            </div>

            <form
                v-if="asksDistance"
                class="grid gap-2"
                @submit.prevent="useDistance"
            >
                <Label for="image-distance">{{
                    t('plan_image.distance')
                }}</Label>
                <div class="flex gap-1">
                    <Input
                        id="image-distance"
                        v-model="distance"
                        v-focus
                        autocomplete="off"
                        :placeholder="t('plan_image.distance_placeholder')"
                        :aria-invalid="isDistanceWrong || undefined"
                        class="h-8 px-2 tabular-nums"
                        data-test="image-distance"
                        @update:model-value="isDistanceWrong = false"
                        @keydown.esc.prevent="emit('done')"
                    />
                    <Button
                        type="submit"
                        size="sm"
                        data-test="image-distance-use"
                    >
                        {{ t('plan_image.distance_use') }}
                    </Button>
                </div>
            </form>

            <p
                v-if="
                    tool.mode.value === 'check' &&
                    tool.isLineDone.value &&
                    tool.length.value !== undefined
                "
                data-test="image-checked"
            >
                <strong class="block text-lg font-semibold tabular-nums">{{
                    formatLength(tool.length.value)
                }}</strong>
                {{ t('plan_image.checked') }}
            </p>

            <div
                v-if="tool.mode.value === 'adjust'"
                class="grid grid-cols-[1fr_6rem] items-center gap-2"
            >
                <Label for="image-rotation">{{
                    t('plan_image.rotation')
                }}</Label>
                <MeasureField
                    id="image-rotation"
                    :value="rotation"
                    :apply="tool.setRotation"
                    data-test="image-rotation"
                    @done="emit('done')"
                />
            </div>

            <div class="grid grid-cols-[1fr_6rem] items-center gap-2">
                <Label for="image-opacity">{{ t('plan_image.opacity') }}</Label>
                <input
                    id="image-opacity"
                    type="range"
                    :min="limits.planImageOpacity.min"
                    :max="limits.planImageOpacity.max"
                    step="5"
                    :value="image.placement.opacity"
                    :disabled="isHidden"
                    :aria-valuetext="`${image.placement.opacity}%`"
                    class="w-full accent-sky-600"
                    data-test="image-opacity"
                    @input="fade"
                    @change="tool.endOpacity"
                    @pointerup="emit('done')"
                />
            </div>

            <div class="grid gap-1 border-y py-3" data-test="image-detection">
                <AiButton
                    :working="detection.working.value"
                    :problem="detection.problem.value"
                    :disabled-reason="detection.disabledReason.value"
                    size="sm"
                    @press="detect()"
                >
                    <ScanSearch />
                    {{ t('detection.detect') }}
                </AiButton>
                <p class="text-xs text-muted-foreground">
                    {{ t('detection.uses_call') }}
                </p>
                <Button
                    v-if="
                        detection.isAnswered.value && !detection.working.value
                    "
                    type="button"
                    variant="outline"
                    size="sm"
                    class="justify-self-start"
                    :disabled="detection.disabledReason.value !== undefined"
                    data-test="detect-again"
                    @click="asksAgain = true"
                    >{{ t('detection.again') }}</Button
                >
            </div>

            <div class="grid grid-cols-2 gap-1">
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    class="col-span-2"
                    data-test="image-hide"
                    @click="setHidden(!isHidden)"
                >
                    <component :is="isHidden ? Eye : EyeOff" />
                    {{ isHidden ? t('plan_image.show') : t('plan_image.hide') }}
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    :disabled="isBusy"
                    data-test="image-replace"
                    @click="input?.click()"
                >
                    <ImageUp />
                    {{ t('plan_image.replace') }}
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    :disabled="isBusy"
                    data-test="image-remove"
                    @click="asksRemoval = true"
                >
                    <Trash2 />
                    {{ t('plan_image.remove') }}
                </Button>
            </div>

            <p
                v-if="size"
                class="text-xs text-muted-foreground"
                data-test="image-size"
            >
                {{ size }}
            </p>
        </template>

        <Dialog
            :open="replacement !== undefined"
            @update:open="((replacement = undefined), emit('done'))"
        >
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{{
                        t('plan_image.replace_title')
                    }}</DialogTitle>
                    <DialogDescription>{{
                        t('plan_image.replace_description')
                    }}</DialogDescription>
                </DialogHeader>
                <DialogFooter class="gap-2">
                    <Button
                        type="button"
                        variant="secondary"
                        @click="((replacement = undefined), emit('done'))"
                        >{{ t('common.cancel') }}</Button
                    >
                    <Button
                        type="button"
                        data-test="image-replace-confirm"
                        @click="replacement && upload(replacement)"
                        >{{ t('plan_image.replace_submit') }}</Button
                    >
                </DialogFooter>
            </DialogContent>
        </Dialog>

        <Dialog v-model:open="asksAgain">
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{{ t('detection.again_title') }}</DialogTitle>
                    <DialogDescription>{{
                        t('detection.again_description')
                    }}</DialogDescription>
                </DialogHeader>
                <DialogFooter class="gap-2">
                    <Button
                        type="button"
                        variant="secondary"
                        @click="asksAgain = false"
                        >{{ t('common.cancel') }}</Button
                    >
                    <AiButton
                        :working="detection.working.value"
                        variant="default"
                        data-test="detect-again-confirm"
                        @press="detect(true)"
                        >{{ t('detection.again_submit') }}</AiButton
                    >
                </DialogFooter>
            </DialogContent>
        </Dialog>

        <Dialog v-model:open="asksRemoval">
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{{
                        t('plan_image.remove_title')
                    }}</DialogTitle>
                    <DialogDescription>{{
                        t('plan_image.remove_description')
                    }}</DialogDescription>
                </DialogHeader>
                <DialogFooter class="gap-2">
                    <Button
                        type="button"
                        variant="secondary"
                        @click="asksRemoval = false"
                        >{{ t('common.cancel') }}</Button
                    >
                    <Button
                        type="button"
                        variant="destructive"
                        data-test="image-remove-confirm"
                        @click="remove"
                        >{{ t('plan_image.remove_submit') }}</Button
                    >
                </DialogFooter>
            </DialogContent>
        </Dialog>
    </section>
</template>
