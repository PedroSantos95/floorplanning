<script setup lang="ts">
import { nextTick, onMounted, shallowRef, useTemplateRef } from 'vue';
import { Input } from '@/components/ui/input';

/**
 * A field for a length or a name. The text is used on Enter and on leaving the
 * field.
 */
const { value, apply, focused } = defineProps<{
    /** The current value with its unit. Empty when several values differ. */
    value: string;
    /** Returns false when the text cannot be used. */
    apply: (text: string) => boolean;
    /** Take the focus as soon as the field is there. */
    focused?: boolean;
}>();

const emit = defineEmits<{
    /** Enter or Escape: the keyboard goes back to the plan. */
    done: [];
    /** The focus has left the field. */
    left: [];
}>();

const field = useTemplateRef<InstanceType<typeof Input>>('field');

/** What the user has typed and is not used yet. */
const draft = shallowRef<string>();
const isWrong = shallowRef(false);

function type(text: string | number) {
    draft.value = String(text);
    isWrong.value = false;
}

/** Text that was not changed is not used, because it may be rounded. */
function use(): boolean {
    const isUsed = draft.value === undefined || apply(draft.value);

    if (isUsed) {
        draft.value = undefined;
    }

    return isUsed;
}

function enter() {
    isWrong.value = !use();

    if (!isWrong.value) {
        emit('done');
    }
}

function drop() {
    draft.value = undefined;
    isWrong.value = false;
}

function escape() {
    drop();
    emit('done');
}

function leave() {
    use();
    drop();
    emit('left');
}

function select(event: FocusEvent) {
    (event.target as HTMLInputElement).select();
}

onMounted(async () => {
    if (focused) {
        await nextTick();
        (field.value?.$el as HTMLInputElement | undefined)?.focus();
    }
});
</script>

<template>
    <Input
        ref="field"
        :model-value="draft ?? value"
        :aria-invalid="isWrong || undefined"
        autocomplete="off"
        class="h-8 px-2 tabular-nums"
        @update:model-value="type"
        @focus="select"
        @blur="leave"
        @keydown.enter.prevent="enter"
        @keydown.esc.prevent="escape"
    />
</template>
