<script setup lang="ts">
import { Form } from '@inertiajs/vue3';
import HomeController from '@/actions/App/Http/Controllers/HomeController';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { t } from '@/lib/i18n';
import type { HomeSummary } from '@/types';

/** Renames `home`, or creates a new home when there is none. */
defineProps<{ home?: HomeSummary }>();

const open = defineModel<boolean>('open', { required: true });
</script>

<template>
    <Dialog v-model:open="open">
        <DialogContent>
            <Form
                v-bind="
                    home
                        ? HomeController.update.form(home.id)
                        : HomeController.store.form()
                "
                :options="{ preserveScroll: true }"
                class="space-y-6"
                v-slot="{ errors, processing }"
                @success="open = false"
            >
                <DialogHeader>
                    <DialogTitle>{{
                        home ? t('homes.rename_title') : t('homes.create_title')
                    }}</DialogTitle>
                    <DialogDescription>{{
                        home
                            ? t('homes.rename_description')
                            : t('homes.create_description')
                    }}</DialogDescription>
                </DialogHeader>

                <div class="grid gap-2">
                    <Label for="home-name">{{ t('homes.name') }}</Label>
                    <Input
                        id="home-name"
                        name="name"
                        required
                        maxlength="100"
                        autocomplete="off"
                        :default-value="home?.name"
                        :placeholder="t('homes.name_placeholder')"
                    />
                    <InputError :message="errors.name" />
                </div>

                <DialogFooter class="gap-2">
                    <DialogClose as-child>
                        <Button type="button" variant="secondary">{{
                            t('common.cancel')
                        }}</Button>
                    </DialogClose>
                    <Button type="submit" :disabled="processing">{{
                        home ? t('common.save') : t('homes.create_submit')
                    }}</Button>
                </DialogFooter>
            </Form>
        </DialogContent>
    </Dialog>
</template>
