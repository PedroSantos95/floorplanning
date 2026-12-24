<script setup lang="ts">
import { useClipboard } from '@vueuse/core';
import { Check, Copy, Link, Share2 } from '@lucide/vue';
import { shallowRef, useId, useTemplateRef, watch } from 'vue';
import InputError from '@/components/InputError.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { ShareLink } from '@/editor/store/sendShareLinks';
import { shareLinkRequests } from '@/editor/store/sendShareLinks';
import { t } from '@/lib/i18n';

/** Creates links to the open variant, and lists the links of the whole home. */
const { homeId, variant } = defineProps<{
    homeId: number;
    variant: { id: number; name: string };
}>();

/** Gives the keyboard back to the plan. */
const emit = defineEmits<{ done: [] }>();

const requests = shareLinkRequests(homeId);
const addressId = useId();
const address = useTemplateRef('address');

const isOpen = shallowRef(false);
const links = shallowRef<ShareLink[]>();
/** Its address is only known until the dialog is closed. */
const created = shallowRef<{ id: number; url: string }>();
const isBusy = shallowRef(false);
const problem = shallowRef<string>();

const { copy, copied } = useClipboard({ legacy: true });

const formatter = new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
});

watch(isOpen, (open) => {
    created.value = undefined;
    problem.value = undefined;
    links.value = undefined;

    if (open) {
        void work(load);
    }
});

/** One request at a time. */
async function work(task: () => Promise<string | undefined>) {
    if (isBusy.value) {
        return;
    }

    isBusy.value = true;
    problem.value = await task();
    isBusy.value = false;
}

async function load() {
    const answer = await requests.list();

    if ('problem' in answer) {
        return answer.problem;
    }

    links.value = answer.links;

    return undefined;
}

async function create() {
    const answer = await requests.create(variant.id);

    if ('problem' in answer) {
        return answer.problem;
    }

    created.value = { id: answer.link.id, url: answer.url };
    links.value = [answer.link, ...(links.value ?? [])];

    return undefined;
}

async function switchOff(id: number) {
    const failed = await requests.switchOff(id);

    if (failed) {
        return failed;
    }

    links.value = links.value?.map((link) =>
        link.id === id ? { ...link, isSwitchedOff: true } : link,
    );

    if (created.value?.id === id) {
        created.value = undefined;
    }

    return undefined;
}

function selectAddress() {
    (address.value?.$el as HTMLInputElement | undefined)?.select();
}

/** The address stays selected, for when the browser does not allow copying. */
async function copyAddress(url: string) {
    selectAddress();
    await copy(url);
}

function giveKeysBack(event: Event) {
    event.preventDefault();
    emit('done');
}
</script>

<template>
    <Dialog v-model:open="isOpen">
        <DialogTrigger as-child>
            <Button
                type="button"
                variant="ghost"
                size="sm"
                class="shrink-0 border shadow-sm"
                :title="t('share.share')"
                data-test="share-open"
            >
                <Share2 />
                <span class="sr-only @min-[80rem]:not-sr-only">{{
                    t('share.share')
                }}</span>
            </Button>
        </DialogTrigger>
        <DialogContent
            class="sm:max-w-xl"
            data-test="share-dialog"
            @close-auto-focus="giveKeysBack"
        >
            <DialogHeader>
                <DialogTitle class="break-words">{{
                    t('share.title', { name: variant.name })
                }}</DialogTitle>
                <DialogDescription>{{
                    t('share.description')
                }}</DialogDescription>
            </DialogHeader>

            <div v-if="created" class="grid gap-2" data-test="share-created">
                <Label :for="addressId">{{ t('share.link') }}</Label>
                <div class="flex gap-2">
                    <Input
                        :id="addressId"
                        ref="address"
                        :model-value="created.url"
                        readonly
                        data-test="share-url"
                        @focus="selectAddress"
                    />
                    <Button
                        type="button"
                        class="shrink-0"
                        data-test="share-copy"
                        @click="copyAddress(created.url)"
                    >
                        <component :is="copied ? Check : Copy" />
                        {{ copied ? t('share.copied') : t('common.copy') }}
                    </Button>
                </div>
                <p class="text-sm text-muted-foreground">
                    {{ t('share.once') }}
                </p>
            </div>
            <Button
                v-else
                type="button"
                class="justify-self-start"
                :disabled="isBusy"
                data-test="share-create"
                @click="work(create)"
            >
                <Link />
                {{ t('share.create') }}
            </Button>

            <InputError :message="problem" />

            <section
                v-if="links"
                class="grid min-w-0 gap-2"
                :aria-label="t('share.list')"
            >
                <h3 class="text-sm font-medium">{{ t('share.list') }}</h3>
                <p
                    v-if="links.length === 0"
                    class="text-sm text-muted-foreground"
                >
                    {{ t('share.none') }}
                </p>
                <ul
                    v-else
                    class="max-h-64 divide-y overflow-y-auto rounded-md border"
                    data-test="share-list"
                >
                    <li
                        v-for="link in links"
                        :key="link.id"
                        class="flex min-h-13 items-center gap-3 px-3 py-2 text-sm"
                        data-test="share-link"
                        :data-id="link.id"
                    >
                        <div
                            class="min-w-0 flex-1"
                            :class="{
                                'text-muted-foreground': link.isSwitchedOff,
                            }"
                        >
                            <div class="flex items-center gap-2">
                                <span class="truncate font-medium">{{
                                    link.variantName
                                }}</span>
                                <Badge
                                    v-if="link.id === created?.id"
                                    variant="secondary"
                                    >{{ t('share.new') }}</Badge
                                >
                            </div>
                            <time
                                :datetime="link.createdAt"
                                class="text-xs text-muted-foreground"
                                >{{
                                    t('share.created', {
                                        time: formatter.format(
                                            new Date(link.createdAt),
                                        ),
                                    })
                                }}</time
                            >
                        </div>
                        <span
                            v-if="link.isSwitchedOff"
                            class="shrink-0 text-xs text-muted-foreground"
                            data-test="share-off"
                            >{{ t('share.switched_off') }}</span
                        >
                        <Button
                            v-else
                            type="button"
                            variant="outline"
                            size="sm"
                            class="shrink-0"
                            :disabled="isBusy"
                            data-test="share-switch-off"
                            @click="work(() => switchOff(link.id))"
                            >{{ t('share.switch_off') }}</Button
                        >
                    </li>
                </ul>
            </section>
        </DialogContent>
    </Dialog>
</template>
