<script setup lang="ts">
import { ChevronDown, Copy, Pencil, Plus, Trash2 } from '@lucide/vue';
import { computed, shallowRef, useId } from 'vue';
import { toast } from 'vue-sonner';
import InputError from '@/components/InputError.vue';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { ProductsById } from '@/editor/model/productItem';
import type { VariantSummary, Variants } from '@/editor/store/variants';
import VariantFacts from '@/editor/VariantFacts.vue';
import { t } from '@/lib/i18n';

/** The variant that is open, a list to choose another one, and what to do. */
const { variants } = defineProps<{
    variants: Variants;
    products: ProductsById;
}>();

/** Gives the keyboard back to the plan. */
const emit = defineEmits<{ done: [] }>();

const { list, current, isBusy } = variants;
const nameId = useId();

const chosen = computed({
    get: () => String(current.value.id),
    set: (id) => variants.open(Number(id)),
});

/** What the dialog is about stays the same when another variant is opened. */
const dialog = shallowRef<{
    action: 'rename' | 'delete';
    variant: VariantSummary;
}>();
const isDialogOpen = shallowRef(false);
const name = shallowRef('');
const problem = shallowRef<string>();

function ask(action: 'rename' | 'delete') {
    dialog.value = { action, variant: current.value };
    name.value = current.value.name;
    problem.value = undefined;
    isDialogOpen.value = true;
}

async function add(work: () => Promise<string | undefined>) {
    const failed = await work();

    if (failed) {
        toast.error(failed);
    }

    emit('done');
}

async function submit() {
    const { action, variant } = dialog.value!;
    const newName = name.value.trim();

    if (isBusy.value || (action === 'rename' && !newName)) {
        return;
    }

    problem.value =
        action === 'rename'
            ? await variants.rename(variant.id, newName)
            : await variants.remove(variant.id);
    isDialogOpen.value = problem.value !== undefined;
}

/** The menu or dialog would give the focus to the button that opened it. */
function giveKeysBack(event: Event) {
    event.preventDefault();

    if (!isDialogOpen.value) {
        emit('done');
    }
}
</script>

<template>
    <DropdownMenu>
        <DropdownMenuTrigger as-child>
            <Button
                type="button"
                variant="ghost"
                size="sm"
                class="min-w-0 border shadow-sm"
                :aria-label="t('variants.choose', { name: current.name })"
                :title="current.name"
                :disabled="isBusy"
                data-test="variant-picker"
            >
                <span class="max-w-48 truncate" data-test="variant-name">{{
                    current.name
                }}</span>
                <ChevronDown />
            </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
            align="start"
            class="w-80"
            data-test="variant-menu"
            @close-auto-focus="giveKeysBack"
        >
            <DropdownMenuLabel>{{ t('variants.title') }}</DropdownMenuLabel>
            <DropdownMenuRadioGroup v-model="chosen">
                <DropdownMenuRadioItem
                    v-for="variant in list"
                    :key="variant.id"
                    :value="String(variant.id)"
                    data-test="variant-option"
                    :data-id="variant.id"
                >
                    <span class="grid min-w-0 flex-1">
                        <span class="truncate">{{ variant.name }}</span>
                        <VariantFacts :variant="variant" :products="products" />
                    </span>
                </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
                data-test="variant-duplicate"
                @select="add(variants.duplicate)"
            >
                <Copy />
                {{ t('variants.duplicate') }}
            </DropdownMenuItem>
            <DropdownMenuItem
                data-test="variant-new"
                @select="add(variants.addEmpty)"
            >
                <Plus />
                {{ t('variants.new') }}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
                data-test="variant-rename"
                @select="ask('rename')"
            >
                <Pencil />
                {{ t('variants.rename') }}
            </DropdownMenuItem>
            <DropdownMenuItem
                variant="destructive"
                :disabled="list.length === 1"
                data-test="variant-delete"
                @select="ask('delete')"
            >
                <Trash2 />
                {{ t('variants.delete') }}
            </DropdownMenuItem>
            <p
                v-if="list.length === 1"
                class="px-2 pt-1 pb-1.5 text-xs text-muted-foreground"
            >
                {{ t('variants.last') }}
            </p>
        </DropdownMenuContent>
    </DropdownMenu>

    <Dialog v-model:open="isDialogOpen">
        <DialogContent
            data-test="variant-dialog"
            @close-auto-focus="giveKeysBack"
        >
            <form v-if="dialog" class="space-y-6" @submit.prevent="submit">
                <DialogHeader>
                    <DialogTitle class="break-words">{{
                        dialog.action === 'rename'
                            ? t('variants.rename_title')
                            : t('variants.delete_title', {
                                  name: dialog.variant.name,
                              })
                    }}</DialogTitle>
                    <DialogDescription>{{
                        t(`variants.${dialog.action}_description`)
                    }}</DialogDescription>
                </DialogHeader>

                <div v-if="dialog.action === 'rename'" class="grid gap-2">
                    <Label :for="nameId">{{ t('variants.name') }}</Label>
                    <Input
                        :id="nameId"
                        v-model="name"
                        required
                        maxlength="100"
                        autocomplete="off"
                        data-test="variant-new-name"
                        @focus="$event.target.select()"
                    />
                </div>
                <InputError :message="problem" />

                <DialogFooter class="gap-2">
                    <DialogClose as-child>
                        <Button type="button" variant="secondary">{{
                            t('common.cancel')
                        }}</Button>
                    </DialogClose>
                    <Button
                        type="submit"
                        :variant="
                            dialog.action === 'delete'
                                ? 'destructive'
                                : 'default'
                        "
                        :disabled="isBusy"
                        data-test="variant-submit"
                        >{{
                            dialog.action === 'delete'
                                ? t('variants.delete_submit')
                                : t('common.save')
                        }}</Button
                    >
                </DialogFooter>
            </form>
        </DialogContent>
    </Dialog>
</template>
