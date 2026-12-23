<script setup lang="ts">
import { Form } from '@inertiajs/vue3';
import HomeController from '@/actions/App/Http/Controllers/HomeController';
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
import { t } from '@/lib/i18n';
import type { HomeSummary } from '@/types';

defineProps<{ home: HomeSummary }>();

const open = defineModel<boolean>('open', { required: true });
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent>
            <Form
                v-bind="HomeController.destroy.form(home.id)"
                :options="{ preserveScroll: true }"
                class="space-y-6"
                v-slot="{ processing }"
                @success="open = false"
            >
                <DialogHeader>
                    <DialogTitle class="break-words">{{
                        t('homes.delete_title', { name: home.name })
                    }}</DialogTitle>
                    <DialogDescription>{{
                        t('homes.delete_description')
                    }}</DialogDescription>
                </DialogHeader>

                <DialogFooter class="gap-2">
                    <DialogClose as-child>
                        <Button type="button" variant="secondary">{{
                            t('common.cancel')
                        }}</Button>
                    </DialogClose>
                    <Button
                        type="submit"
                        variant="destructive"
                        :disabled="processing"
                        >{{ t('homes.delete_submit') }}</Button
                    >
                </DialogFooter>
            </Form>
        </DialogContent>
    </Dialog>
</template>
