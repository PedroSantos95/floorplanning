import type { Camera, Object3D } from 'three';
import { Group, PointLight, SpotLight, Vector3 } from 'three';
import type { CustomOf } from '../model/customModel.ts';
import { withCustomModels } from '../model/customModel.ts';
import type { HomeDocuments } from '../model/documents.ts';
import type { Item } from '../model/items.ts';
import type { Bulb } from '../model/lamps.ts';
import { bulbOf, hasSameLook, isLit, lightOf } from '../model/lamps.ts';
import {
    LAMP_DIRECTIONS,
    LAMP_WALL_NUMBERS,
    lampWalls,
} from '../model/lampWalls.ts';
import type { DrawnModel, LampLight } from '../model/library.ts';
import { metresToMillimetres, millimetresToMetres } from '../model/units.ts';
import { createLampShader, MOST_LAMPS, NO_CONE } from './lampShader.ts';
import type { Turn } from './lampTurns.ts';
import { createLampTurns, nearestLamps, SHADOW_LAMPS } from './lampTurns.ts';
import type { LampLighting } from './lighting.ts';
import { LAMP_CONE, LAMP_EDGE, lampLighting } from './lighting.ts';

/** How far the camera moves before other lamps can get shadows, in metres. */
const MOVES = 0.5;

/** Pixels on each side of a shadow map, of a lamp to all sides for one of six. */
const SPOT_PIXELS = 1024;
const POINT_PIXELS = 512;

/** Under a shade nothing this near to the bulb throws a shadow, in metres. */
const INSIDE_SHADE = 0.1;

/** How far the walls are looked at beyond any light, in millimetres. */
const LONGEST_REACH = 20000;

type Lamp = {
    item: Item;
    light: LampLight;
    lighting: LampLighting;
    bulb: Bulb;
    /** The bulb in the scene. */
    place: Vector3;
    /** What is nearer to the bulb belongs to the lamp, in metres. */
    near: number;
    /** What the walls leave of the light. */
    walls: Float32Array;
};

/** The two lights of a place with shadows. At most one of them is on. */
type Slot = { point: PointLight; spot: SpotLight; shown?: string };

export type LampLights = {
    readonly object: Group;
    /** The items or the plan have changed. */
    update: (home: HomeDocuments, isPlanNew: boolean) => void;
    /** A model was loaded or a product has changed, so items look different. */
    showLoaded: () => void;
    /** Let everything in an object show the light, also what is new in it. */
    applyTo: (object: Object3D) => void;
    setShadows: (shown: boolean) => void;
    /**
     * Choose the lamps with shadows, before a frame.
     *
     * @returns whether shadows have to be drawn, and whether another frame is
     * needed.
     */
    prepare: (
        camera: Camera,
        now: number,
    ) => { hasNewShadows: boolean; goesOn: boolean };
    dispose: () => void;
};

/**
 * The light of the lamps that are on. All of them shine through `lampShader.ts`,
 * which knows the walls and no furniture. The nearest few shine through a light
 * of Three.js instead, with real shadows. There are always as many of those,
 * and an unused one has the strength 0, because another number of lights
 * compiles every shader again.
 */
export function createLampLights(
    library: readonly DrawnModel[],
    customOf: CustomOf = () => undefined,
): LampLights {
    const object = new Group();
    const models = withCustomModels(library, customOf);
    const shader = createLampShader();
    const turns = createLampTurns();
    const slots: Slot[] = turns.turns.map(() => createSlot());
    const chosenAt = new Vector3();
    let lamps = new Map<string, Lamp>();
    /** Those the shader has, each at the place of its numbers. */
    let sent: Lamp[] = [];
    let last: HomeDocuments | undefined;
    let hasShadows = true;
    let isChoiceOld = true;
    let isLightOld = true;

    for (const { point, spot } of slots) {
        object.add(point, spot, spot.target);
    }

    const lampOf = (
        home: HomeDocuments,
        item: Item,
        isPlanNew: boolean,
    ): Lamp | undefined => {
        const model = models.get(item.libraryModelId);

        if (!model?.light || !isLit(item, models)) {
            return undefined;
        }

        const before = lamps.get(item.id);

        if (!isPlanNew && before?.item === item) {
            return before;
        }

        const { light } = model;
        const bulb = bulbOf(home.plan, item, { ...model, light });
        const isSamePlace =
            before?.bulb.point.x === bulb.point.x &&
            before.bulb.point.y === bulb.point.y &&
            before.bulb.height === bulb.height;

        return {
            item,
            light,
            lighting: lampLighting(lightOf(item), light),
            bulb,
            place: new Vector3(
                millimetresToMetres(bulb.point.x),
                millimetresToMetres(bulb.height),
                millimetresToMetres(bulb.point.y),
            ),
            near: nearOf(item, model, light),
            walls:
                before && isSamePlace && !isPlanNew
                    ? before.walls
                    : lampWalls(home.plan, bulb, LONGEST_REACH),
        };
    };

    const markOld = (slot: Slot) => {
        slot.point.shadow.needsUpdate = true;
        slot.spot.shadow.needsUpdate = true;
    };

    /** Give a slot the light of its lamp, or none. */
    const showTurn = ({ point, spot }: Slot, turn: Turn) => {
        const lamp = turn.lamp === undefined ? undefined : lamps.get(turn.lamp);

        point.intensity = 0;
        spot.intensity = 0;

        if (!lamp) {
            return;
        }

        const light = lamp.light.kind === 'point' ? point : spot;
        const { camera } = light.shadow;

        light.intensity = lamp.lighting.strength * turn.share;
        light.color.copy(lamp.lighting.colour);
        light.distance = lamp.lighting.reach;
        light.position.copy(lamp.place);

        if (camera.near !== lamp.near) {
            camera.near = lamp.near;
            camera.updateProjectionMatrix();
        }

        // Straight down.
        spot.target.position.copy(lamp.place).y -= 1;
    };

    const choose = (camera: Vector3) => {
        const byDistance = [...lamps.values()]
            .map((lamp) => ({
                lamp,
                id: lamp.item.id,
                distance: lamp.place.distanceTo(camera),
            }))
            .sort((a, b) => a.distance - b.distance);
        const next = byDistance.slice(0, MOST_LAMPS);
        const had = new Set(turns.turns.flatMap(({ lamp }) => lamp ?? []));
        const chosen = new Set(next.map(({ lamp }) => lamp));

        turns.want(hasShadows ? nearestLamps(next, had) : []);
        chosenAt.copy(camera);

        // In the order of the items, so that a walk changes nothing here.
        const nextSent = [...lamps.values()].filter((lamp) => chosen.has(lamp));

        nextSent.forEach(({ walls }, row) => {
            if (sent[row]?.walls !== walls) {
                sendWalls(shader.walls, row, walls);
            }
        });
        sent = nextSent;
    };

    const send = () => {
        const shares = new Map(
            turns.turns.map(({ lamp, share }) => [lamp, share]),
        );
        let count = 0;

        // Its row in the walls belongs to a lamp, so all of them are sent.
        for (const { item, place, light, lighting } of sent) {
            const rest = lighting.strength * (1 - (shares.get(item.id) ?? 0));
            const { r, g, b } = lighting.colour;

            // Without a reach the shader leaves it out at once.
            shader.places[count].set(
                place.x,
                place.y,
                place.z,
                rest > 0 ? lighting.reach : 0,
            );
            shader.lights[count].set(
                r * rest,
                g * rest,
                b * rest,
                light.kind === 'spot' ? Math.cos(LAMP_CONE) : NO_CONE,
            );
            count++;
        }

        shader.count.value = count;
    };

    const update = (home: HomeDocuments, isPlanNew: boolean) => {
        const before = lamps;
        const changed = changedItems(last?.items ?? [], home.items);

        lamps = new Map(
            home.items.flatMap((item) => {
                const lamp = lampOf(home, item, isPlanNew);

                return lamp ? [[item.id, lamp]] : [];
            }),
        );
        last = home;

        for (const slot of slots) {
            const lamp = slot.shown && lamps.get(slot.shown);
            const old = slot.shown && before.get(slot.shown);

            if (
                lamp &&
                (isPlanNew ||
                    (old && !lamp.place.equals(old.place)) ||
                    changed.some((item) => isInLight(item, lamp)))
            ) {
                markOld(slot);
            }
        }

        isChoiceOld = true;
        isLightOld = true;
    };

    return {
        object,
        applyTo: shader.applyTo,
        update,
        showLoaded() {
            if (last) {
                update(last, false);
            }

            slots.forEach(markOld);
        },
        setShadows(shown) {
            hasShadows = shown;

            for (const slot of slots) {
                slot.point.visible = shown;
                slot.spot.visible = shown;
                markOld(slot);
            }

            isChoiceOld = true;
            isLightOld = true;
        },
        prepare(camera, now) {
            if (
                isChoiceOld ||
                (lamps.size > SHADOW_LAMPS &&
                    camera.position.distanceTo(chosenAt) > MOVES)
            ) {
                isChoiceOld = false;
                isLightOld = true;
                choose(camera.position);
            }

            // A lamp that was turned off has nothing left to fade.
            for (const turn of turns.turns) {
                if (
                    turn.lamp !== undefined &&
                    (!hasShadows || !lamps.has(turn.lamp))
                ) {
                    turn.lamp = undefined;
                    turn.share = 0;
                }
            }

            const goesOn = turns.step(now);

            if (goesOn || isLightOld) {
                turns.turns.forEach((turn, index) => {
                    const slot = slots[index];

                    if (turn.lamp !== slot.shown) {
                        slot.shown = turn.lamp;
                        markOld(slot);
                    }

                    showTurn(slot, turn);
                });
                send();
            }

            // One more time after the last step, which has just been shown.
            isLightOld = goesOn;

            let hasNewShadows = false;

            for (const { point, spot, shown } of slots) {
                const kind = shown && lamps.get(shown)?.light.kind;

                // The light that is not in use draws nothing.
                point.shadow.needsUpdate &&= kind === 'point';
                spot.shadow.needsUpdate &&= kind === 'spot';
                hasNewShadows ||=
                    point.shadow.needsUpdate || spot.shadow.needsUpdate;
            }

            return { hasNewShadows: hasNewShadows && hasShadows, goesOn };
        },
        dispose() {
            for (const { point, spot } of slots) {
                point.dispose();
                spot.dispose();
            }

            shader.dispose();
        },
    };
}

function createSlot(): Slot {
    const point = new PointLight(0xffffff, 0);
    const spot = new SpotLight(0xffffff, 0, 0, LAMP_CONE, LAMP_EDGE);

    point.shadow.mapSize.set(POINT_PIXELS, POINT_PIXELS);
    spot.shadow.mapSize.set(SPOT_PIXELS, SPOT_PIXELS);

    for (const light of [point, spot]) {
        light.castShadow = true;
        // Only when something near the lamp has changed.
        light.shadow.autoUpdate = false;
        light.shadow.bias = -0.002;
        light.shadow.normalBias = 0.02;
    }

    return { point, spot };
}

/** The shade must not throw its shadow over the whole room. */
function nearOf(item: Item, model: DrawnModel, light: LampLight): number {
    const size = item.height / model.height;

    if (light.kind === 'point') {
        return millimetresToMetres(Math.max(item.width, item.depth) / 2);
    }

    // On the ceiling nothing of the lamp is below its lowest point.
    return item.mount === 'ceiling'
        ? millimetresToMetres(light.at[1] * size + 10)
        : INSIDE_SHADE * size;
}

/** Put what the walls leave of one lamp in its row, in metres. */
function sendWalls(
    walls: ReturnType<typeof createLampShader>['walls'],
    row: number,
    numbers: Float32Array,
): void {
    const data = walls.image.data as Float32Array;
    const start = row * LAMP_DIRECTIONS * LAMP_WALL_NUMBERS;

    for (let at = 0; at < numbers.length; at++) {
        // The first and the last are distances and the others are slopes.
        const isSlope = at % 4 === 1 || at % 4 === 2;

        data[start + at] = isSlope
            ? numbers[at]
            : millimetresToMetres(numbers[at]);
    }

    walls.needsUpdate = true;
}

/** Items that have come, gone, moved or got another shape, as before and now. */
function changedItems(before: readonly Item[], after: readonly Item[]): Item[] {
    if (before === after) {
        return [];
    }

    const old = new Map(before.map((item) => [item.id, item]));
    const changed: Item[] = [];

    for (const item of after) {
        const was = old.get(item.id);

        old.delete(item.id);

        if (!was || (was !== item && !hasSameLook(was, item))) {
            changed.push(item, ...(was ? [was] : []));
        }
    }

    return [...changed, ...old.values()];
}

/** Whether an item is near enough to a lamp to throw a shadow in its light. */
function isInLight(item: Item, { bulb, lighting }: Lamp): boolean {
    return (
        Math.hypot(item.x - bulb.point.x, item.y - bulb.point.y) <
        metresToMillimetres(lighting.reach) + item.width + item.depth
    );
}
