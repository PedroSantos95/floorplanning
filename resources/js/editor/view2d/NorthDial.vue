<script setup lang="ts">
import { computed, shallowRef, useTemplateRef } from 'vue';
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import { formatDegrees } from '@/editor/format';
import limits from '@/editor/model/limits.json';
import { setSun, sunOf, sunPosition, wholeTurn } from '@/editor/model/sun';
import type { HomeStore } from '@/editor/store/homeStore';
import { t } from '@/lib/i18n';

// The tooltip around it has no element of its own.
defineOptions({ inheritAttrs: false });

const { store } = defineProps<{ store: HomeStore }>();

const emit = defineEmits<{
    /** The keyboard goes back to the plan. */
    done: [];
}>();

/** Most homes stand square to north, so it stops at these, in degrees. */
const STOPS = 45;
const STOP_REACH = 3;

const dial = useTemplateRef<HTMLElement>('dial');
const sun = computed(() => sunOf(store.plan.value));

/** The side from which the sun shines. There is none at night. */
const sunTurn = computed(() => {
    const { altitude, azimuth } = sunPosition(sun.value);

    return altitude > 0 ? azimuth + sun.value.northDeg : undefined;
});

const drag = shallowRef<{
    pointerId: number;
    group: symbol;
    /** The pointer's direction and north when it was pressed. */
    from: number;
    north: number;
}>();

function turnTo(northDeg: number, group?: symbol) {
    store.run(
        ({ plan }) => ({
            plan: setSun(plan, { northDeg: wholeTurn(northDeg) }),
        }),
        group,
    );
}

/** The direction from the middle of the dial, clockwise from the top. */
function directionOf({ clientX, clientY }: PointerEvent): number {
    const { x, y, width, height } = dial.value!.getBoundingClientRect();

    return (
        (Math.atan2(clientX - x - width / 2, y + height / 2 - clientY) * 180) /
        Math.PI
    );
}

function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 || drag.value) {
        return;
    }

    dial.value?.setPointerCapture(event.pointerId);
    drag.value = {
        pointerId: event.pointerId,
        group: Symbol('north'),
        from: directionOf(event),
        north: sun.value.northDeg,
    };
}

function onPointerMove(event: PointerEvent) {
    if (drag.value?.pointerId !== event.pointerId) {
        return;
    }

    const { from, north, group } = drag.value;
    const turned = north + directionOf(event) - from;
    const stop = Math.round(turned / STOPS) * STOPS;
    const snaps =
        store.snaps.value &&
        !event.altKey &&
        Math.abs(turned - stop) <= STOP_REACH;

    turnTo(snaps ? stop : turned, group);
}

function endDrag(event: PointerEvent) {
    if (drag.value?.pointerId === event.pointerId) {
        drag.value = undefined;
        emit('done');
    }
}

/** A key that is held is one step in undo. */
let held: symbol | undefined;

/** The plan listens too, so what is used here goes no further. */
function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[
        event.key
    ];

    if (event.key === 'Escape') {
        if (drag.value) {
            store.cancel(drag.value.group);
            drag.value = undefined;
        }

        emit('done');
    } else if (step && !event.ctrlKey && !event.metaKey) {
        held ??= Symbol('north');
        turnTo(sun.value.northDeg + step * (event.shiftKey ? 15 : 1), held);
    } else {
        return;
    }

    event.preventDefault();
    event.stopPropagation();
}
</script>

<template>
    <Tooltip>
        <TooltipTrigger as-child>
            <div
                v-bind="$attrs"
                ref="dial"
                role="slider"
                tabindex="0"
                :aria-label="t('sun.north')"
                :aria-valuemin="limits.northDeg.min"
                :aria-valuemax="limits.northDeg.max"
                :aria-valuenow="sun.northDeg"
                :aria-valuetext="formatDegrees(sun.northDeg)"
                data-test="north"
                class="size-18 touch-none rounded-full border bg-background shadow-sm outline-none select-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                :class="drag ? 'cursor-grabbing' : 'cursor-grab'"
                @pointerdown="onPointerDown"
                @pointermove="onPointerMove"
                @pointerup="endDrag"
                @pointercancel="endDrag"
                @keydown="onKeyDown"
                @keyup="held = undefined"
                @blur="held = undefined"
            >
                <svg viewBox="-36 -36 72 72" class="size-full">
                    <g :transform="`rotate(${sun.northDeg})`">
                        <path
                            v-for="turn in 8"
                            :key="turn"
                            d="M0 -33V-30"
                            :transform="`rotate(${turn * 45})`"
                            class="stroke-muted-foreground/60"
                        />
                        <path d="M0 -34L5 -26H-5Z" class="fill-red-600" />
                        <text
                            y="-14"
                            text-anchor="middle"
                            class="fill-current text-[11px] font-semibold"
                        >
                            {{ t('sun.north_letter') }}
                        </text>
                    </g>
                    <circle
                        v-if="sunTurn !== undefined"
                        cy="-25"
                        :transform="`rotate(${sunTurn})`"
                        r="4"
                        data-test="sun-mark"
                        class="fill-amber-400 stroke-amber-600"
                    />
                    <text
                        text-anchor="middle"
                        dominant-baseline="central"
                        class="fill-muted-foreground text-[11px] tabular-nums"
                    >
                        {{ formatDegrees(sun.northDeg) }}
                    </text>
                </svg>
            </div>
        </TooltipTrigger>
        <TooltipContent side="left">{{ t('sun.north_hint') }}</TooltipContent>
    </Tooltip>
</template>
