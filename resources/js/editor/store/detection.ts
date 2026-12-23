import type { ComputedRef } from 'vue';
import { computed, shallowRef } from 'vue';
import { t } from '../../lib/i18n.ts';
import type {
    AddMode,
    Detection,
    PlacedDetection,
} from '../model/detection.ts';
import {
    addDetection,
    placeDetection,
    readDetection,
    sentSize,
} from '../model/detection.ts';
import type { HomeSettings } from '../model/plan.ts';
import type { HomeStore } from './homeStore.ts';

/** Reading walls, doors and windows from the plan image with the AI. */
export type PlanDetection = {
    working: Readonly<{ value: boolean }>;
    /** Why there is nothing to show. */
    problem: ComputedRef<string | undefined>;
    /** Why it cannot be used now. */
    disabledReason: ComputedRef<string | undefined>;
    /** This image has an answer, so asking again needs a confirmation. */
    isAnswered: ComputedRef<boolean>;
    /**
     * What was found, where the image lies now. It waits for the user and is not
     * part of the plan. It follows the image and goes away with it.
     */
    preview: ComputedRef<PlacedDetection | undefined>;
    /** Something was just added, so the user is told to compare it. */
    isAdded: Readonly<{ value: boolean }>;
    /** `again` makes a new call. Ask the user first. */
    detect: (again?: boolean) => Promise<void>;
    discard: () => void;
    /** One step in undo. Returns why it did not work, or nothing. */
    accept: (mode: AddMode) => string | undefined;
    /** The user has read it, or has taken the step back. */
    endAdded: () => void;
};

/** What came of the last request, for one image. */
type Outcome = {
    imageId: number;
    /** Missing when nothing in the answer could be used. */
    detection?: Detection;
    isAnswered: boolean;
    problem?: string;
};

/** A call of `useAiCall`, for the route that reads an image. */
export type DetectionCall = {
    working: Readonly<{ value: boolean }>;
    problem: Readonly<{ value: string | undefined }>;
    failure: Readonly<{ value: string | undefined }>;
    ask: (
        imageId: number,
        again: boolean,
    ) => Promise<Record<string, unknown> | undefined>;
};

/**
 * It lives as long as the page, so the call goes on while the user draws, uses
 * another tool or looks at the 3D view.
 */
export function createDetection({
    store,
    settings,
    call,
}: {
    store: Pick<HomeStore, 'plan' | 'planImage' | 'isImageBusy' | 'run'>;
    settings: HomeSettings;
    call: DetectionCall;
}): PlanDetection {
    const last = shallowRef<Outcome>();
    const isOpen = shallowRef(false);
    const isAdded = shallowRef(false);

    /** Nothing that was found on an earlier image counts for this one. */
    const outcome = computed(() =>
        last.value && last.value.imageId === store.planImage.value?.id
            ? last.value
            : undefined,
    );

    const disabledReason = computed(() => {
        const image = store.planImage.value;

        if (!image || image.placement.mmPerPixel === null) {
            return t('detection.needs_scale');
        }

        return image.placement.hidden ? t('detection.needs_image') : undefined;
    });

    const placed = computed(() => {
        const image = store.planImage.value;
        const detection = isOpen.value && outcome.value?.detection;

        return image && detection && !disabledReason.value
            ? { found: placeDetection(image, detection, settings) }
            : undefined;
    });

    return {
        working: call.working,
        disabledReason,
        isAnswered: computed(() => outcome.value?.isAnswered === true),
        problem: computed(
            () =>
                outcome.value?.problem ??
                // At this scale no wall is long enough.
                (placed.value && !placed.value.found
                    ? t('detection.nothing')
                    : undefined),
        ),
        preview: computed(() => placed.value?.found),
        isAdded,
        async detect(again = false) {
            const image = store.planImage.value;

            if (
                !image ||
                disabledReason.value ||
                store.isImageBusy.value ||
                call.working.value
            ) {
                return;
            }

            last.value = undefined;
            isOpen.value = false;
            isAdded.value = false;

            const answer = await call.ask(image.id, again);

            if (store.planImage.value?.id !== image.id) {
                return;
            }

            const detection = readDetection(answer, sentSize(image));
            const isAnswered =
                answer !== undefined || call.failure.value === 'wrong_shape';

            last.value = {
                imageId: image.id,
                detection,
                isAnswered,
                problem: detection
                    ? undefined
                    : isAnswered
                      ? t('detection.nothing')
                      : call.problem.value,
            };
            isOpen.value = detection !== undefined;
        },
        discard() {
            isOpen.value = false;
        },
        accept(mode) {
            const found = placed.value?.found;

            if (!found) {
                return undefined;
            }

            const result = addDetection(
                store.plan.value,
                found,
                mode,
                settings,
            );

            if ('refused' in result) {
                return t(`editor.wall_${result.refused}`);
            }

            if (!store.run(() => result)) {
                return t('detection.already_there');
            }

            isOpen.value = false;
            isAdded.value = true;

            return undefined;
        },
        endAdded() {
            isAdded.value = false;
        },
    };
}
