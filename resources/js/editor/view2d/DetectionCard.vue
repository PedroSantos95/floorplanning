<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import type { AddMode } from '@/editor/model/detection';
import type { PlanDetection } from '@/editor/store/detection';
import { t } from '@/lib/i18n';

/**
 * The preview of what the AI has found, with what to do with it. It stays in
 * view with every tool. `quiet` leaves out what the panel of the image shows.
 */
const { detection, hasWalls, quiet } = defineProps<{
    detection: PlanDetection;
    /** The plan has walls already. */
    hasWalls: boolean;
    quiet: boolean;
}>();

const emit = defineEmits<{
    /** The walls were added to the plan. */
    added: [];
    /** The keyboard goes back to the plan. */
    done: [];
}>();

const refused = shallowRef<string>();
const preview = computed(() => detection.preview.value);

watch(preview, () => (refused.value = undefined));

const found = computed(() => {
    const { walls, doors, windows } = preview.value!.counts;

    return [
        t(walls === 1 ? 'detection.wall' : 'detection.walls', { count: walls }),
        t(doors === 1 ? 'detection.door' : 'detection.doors', { count: doors }),
        t(windows === 1 ? 'detection.window' : 'detection.windows', {
            count: windows,
        }),
    ].join(', ');
});

const note = computed(() => {
    if (detection.isAdded.value) {
        return { text: t('detection.added'), isProblem: false };
    }

    if (quiet) {
        return undefined;
    }

    return detection.working.value
        ? { text: t('detection.working'), isProblem: false }
        : detection.problem.value
          ? { text: detection.problem.value, isProblem: true }
          : undefined;
});

function accept(mode: AddMode) {
    refused.value = detection.accept(mode);

    if (!refused.value) {
        emit('added');
    }
}

function discard() {
    detection.discard();
    emit('done');
}

function endAdded() {
    detection.endAdded();
    emit('done');
}
</script>

<template>
    <section
        v-if="preview"
        :aria-label="t('detection.title')"
        data-test="detection-card"
        class="flex gap-x-4 gap-y-2 rounded-lg border bg-background px-3 py-2 text-sm shadow-sm"
        :class="hasWalls ? 'flex-col items-start' : 'flex-wrap items-center'"
    >
        <div class="max-w-sm">
            <p role="status">
                <span class="sr-only">{{ t('detection.title') }}</span>
                <strong class="font-semibold" data-test="detection-count">{{
                    found
                }}</strong>
            </p>
            <p v-if="hasWalls" class="text-xs text-muted-foreground">
                {{ t('detection.has_walls') }}
            </p>
            <p
                v-if="refused"
                role="alert"
                class="text-destructive"
                data-test="detection-refused"
            >
                {{ refused }}
            </p>
        </div>
        <div class="flex flex-wrap gap-1">
            <Button
                type="button"
                size="sm"
                data-test="detection-add"
                @click="accept('add')"
                >{{
                    hasWalls ? t('detection.add') : t('detection.accept')
                }}</Button
            >
            <Button
                v-if="hasWalls"
                type="button"
                size="sm"
                variant="outline"
                data-test="detection-replace"
                @click="accept('replace')"
                >{{ t('detection.replace') }}</Button
            >
            <Button
                type="button"
                size="sm"
                variant="ghost"
                data-test="detection-discard"
                @click="discard"
                >{{ t('detection.discard') }}</Button
            >
        </div>
    </section>

    <div
        v-else-if="note"
        :role="note.isProblem ? 'alert' : 'status'"
        data-test="detection-note"
        class="flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm shadow-sm"
        :class="note.isProblem ? 'border-destructive text-destructive' : ''"
    >
        <Spinner v-if="detection.working.value" class="shrink-0" />
        <span class="max-w-md">{{ note.text }}</span>
        <Button
            v-if="detection.isAdded.value"
            type="button"
            size="sm"
            variant="outline"
            data-test="detection-added-ok"
            @click="endAdded"
            >{{ t('detection.added_ok') }}</Button
        >
    </div>
</template>
