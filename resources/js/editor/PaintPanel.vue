<script setup lang="ts">
import { RotateCw, Undo2 } from '@lucide/vue';
import { computed } from 'vue';
import { Button } from '@/components/ui/button';
import ColourChoice from '@/editor/ColourChoice.vue';
import type { RoomPaint } from '@/editor/model/paint';
import {
    DEFAULT_FLOOR_COLOUR,
    FLOOR_MATERIALS,
    floorLook,
    ownColour,
    PLAIN,
    setFaceColour,
    setRoomPaint,
    turnedFloor,
    wallColourOf,
} from '@/editor/model/paint';
import { roomsOf } from '@/editor/model/rooms';
import { selectedFace, selectedRoom } from '@/editor/model/selection';
import type { HomeStore } from '@/editor/store/homeStore';
import type { TranslationKey } from '@/lib/i18n';
import { t } from '@/lib/i18n';

/**
 * The walls and the floor of the selected room, or the colour of the selected
 * wall face. Nothing is shown when something else is selected.
 */
const { store } = defineProps<{ store: HomeStore }>();

const emit = defineEmits<{
    /** The keyboard goes back to the plan. */
    done: [];
}>();

const plan = store.planShape;
const room = computed(() => selectedRoom(plan.value, store.selection.value));
const face = computed(() => selectedFace(store.selection.value));

const floor = computed(() => floorLook(room.value));

const ownFaceColour = computed(() => {
    const wall = plan.value.walls.find(({ id }) => id === face.value?.wallId);

    return face.value && ownColour(wall, face.value.side);
});

/** The room that the selected face looks into. Nothing for an outside face. */
const facedRoom = computed(() =>
    roomsOf(plan.value).find(({ walls }) =>
        walls.some(
            ({ wallId, side }) =>
                wallId === face.value?.wallId && side === face.value.side,
        ),
    ),
);

const faceColour = computed(
    () =>
        ownFaceColour.value ??
        (facedRoom.value
            ? wallColourOf(facedRoom.value)
            : store.settings.value.outsideColour),
);

const FLOORS = [
    ...FLOOR_MATERIALS.map(({ id }) => ({
        id,
        picture: `/materials/${id}-preview.webp`,
    })),
    { id: PLAIN, picture: undefined },
];

/** Every id in `floorMaterials.json` has its name in `lang/en.json`. */
const floorName = (id: string) => t(`paint.floor_${id}` as TranslationKey);

function paint(change: RoomPaint, group?: symbol) {
    store.run((home) => {
        const painted = selectedRoom(home.plan, store.selection.value);

        return painted
            ? { plan: setRoomPaint(home.plan, painted, change) }
            : {};
    }, group);
}

function paintFace(colour: string | undefined, group?: symbol) {
    const selected = face.value;

    if (selected) {
        store.run(
            (home) => ({ plan: setFaceColour(home.plan, selected, colour) }),
            group,
        );
    }
}
</script>

<template>
    <section
        v-if="room"
        :aria-label="t('paint.room')"
        data-test="paint-panel"
        class="grid gap-3 text-sm"
    >
        <h2 class="truncate font-medium">
            {{ room.details?.name ?? t('paint.room') }}
        </h2>
        <div class="grid gap-2" data-test="paint-walls">
            <h3 class="text-muted-foreground">{{ t('paint.walls') }}</h3>
            <ColourChoice
                :value="wallColourOf(room)"
                :label="t('paint.walls')"
                @pick="(colour, group) => paint({ wallColour: colour }, group)"
                @done="emit('done')"
            />
        </div>
        <div class="grid gap-2 border-t pt-3" data-test="paint-floor">
            <h3 class="text-muted-foreground">{{ t('paint.floor') }}</h3>
            <div
                role="group"
                :aria-label="t('paint.floor')"
                class="grid grid-cols-5 gap-1.5"
            >
                <button
                    v-for="{ id, picture } in FLOORS"
                    :key="id"
                    type="button"
                    :aria-label="floorName(id)"
                    :title="floorName(id)"
                    :aria-pressed="floor.material === id"
                    :data-material="id"
                    data-test="floor-material"
                    class="aspect-square overflow-hidden rounded-md border border-black/20 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:ring-2 aria-pressed:ring-sky-600"
                    @click="(paint({ floorMaterial: id }), emit('done'))"
                >
                    <img
                        v-if="picture"
                        :src="picture"
                        alt=""
                        class="size-full"
                    />
                    <span
                        v-else
                        class="block size-full"
                        :style="{
                            backgroundColor:
                                room.details?.floorColour ??
                                DEFAULT_FLOOR_COLOUR,
                        }"
                    />
                </button>
            </div>
            <p data-test="floor-name">{{ floorName(floor.material) }}</p>
            <ColourChoice
                v-if="floor.material === PLAIN"
                :value="floor.colour"
                :label="t('paint.floor_colour')"
                data-test="floor-colour"
                @pick="(colour, group) => paint({ floorColour: colour }, group)"
                @done="emit('done')"
            />
            <Button
                v-else
                type="button"
                variant="outline"
                size="sm"
                data-test="turn-floor"
                @click="
                    (paint({ floorRotation: turnedFloor(floor.rotation) }),
                    emit('done'))
                "
            >
                <RotateCw />
                {{ t('paint.turn_floor') }}
            </Button>
        </div>
    </section>
    <section
        v-else-if="face"
        :aria-label="t('paint.face')"
        data-test="paint-panel"
        class="grid gap-3 text-sm"
    >
        <h2 class="font-medium">
            {{ facedRoom ? t('paint.face') : t('paint.outside_face') }}
        </h2>
        <ColourChoice
            :value="faceColour"
            :label="t('paint.face')"
            data-test="face-colour"
            @pick="paintFace"
            @done="emit('done')"
        />
        <Button
            v-if="ownFaceColour"
            type="button"
            variant="outline"
            size="sm"
            data-test="use-room-colour"
            @click="(paintFace(undefined), emit('done'))"
        >
            <Undo2 />
            {{
                facedRoom
                    ? t('paint.use_room_colour')
                    : t('paint.use_outside_colour')
            }}
        </Button>
        <p v-else class="text-muted-foreground" data-test="face-note">
            {{
                facedRoom
                    ? t('paint.has_room_colour')
                    : t('paint.has_outside_colour')
            }}
        </p>
    </section>
</template>
