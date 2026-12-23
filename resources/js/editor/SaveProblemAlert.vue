<script setup lang="ts">
import { CircleAlert } from '@lucide/vue';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { SaveProblem } from '@/editor/store/autosave';
import { t } from '@/lib/i18n';

defineProps<{ problem: SaveProblem }>();

defineEmits<{ reload: [] }>();
</script>

<template>
    <Alert variant="destructive" :data-test="`save-problem-${problem}`">
        <CircleAlert />
        <AlertTitle>{{ t(`editor.${problem}_title`) }}</AlertTitle>
        <AlertDescription>
            <p>{{ t(`editor.${problem}_text`) }}</p>
            <Button
                v-if="problem !== 'failed'"
                size="sm"
                variant="outline"
                class="mt-2 text-foreground"
                @click="$emit('reload')"
            >
                {{ t('editor.reload') }}
            </Button>
        </AlertDescription>
    </Alert>
</template>
