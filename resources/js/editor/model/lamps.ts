import type { CustomOf } from './customModel.ts';
import { onPlan } from './footprint.ts';
import type { Point } from './geometry.ts';
import { bottomOf } from './itemHeight.ts';
import type { Item } from './items.ts';
import type { LibraryModel } from './library.ts';
import limits from './limits.json' with { type: 'json' };
import type { Plan } from './plan.ts';

/** The colours a lamp can have, from yellow to blue. */
export const LIGHT_COLOURS = ['warm', 'neutral', 'cool'] as const;

export type LightColour = (typeof LIGHT_COLOURS)[number];

/** How a lamp is set. */
export type LightSettings = {
    isOn: boolean;
    /** In percent. At 100 the lamp is as bright as its model says. */
    strength: number;
    colour: LightColour;
};

/** Of a new lamp, and of one that was placed before lamps gave light. */
export const NEW_LIGHT: LightSettings = {
    isOn: true,
    strength: 100,
    colour: 'warm',
};

/**
 * Whichever models there are. Only those with a light are lamps. Make the map
 * with `withCustomModels`, because a custom model has no bulb.
 */
export type LitModels = ReadonlyMap<
    string,
    Partial<Pick<LibraryModel, 'light'>>
> & { customOf?: CustomOf };

/** Where the bulb of an item is. */
export type Bulb = {
    /** On the plan, not rounded. */
    point: Point;
    /** Above the floor, in millimetres. */
    height: number;
};

export function isLamp(item: Item, models: LitModels): boolean {
    return (
        Boolean(models.get(item.libraryModelId)?.light) &&
        !models.customOf?.(item)
    );
}

/** The settings of a lamp. What the item does not say is as when new. */
export function lightOf({
    lightOn = NEW_LIGHT.isOn,
    lightStrength = NEW_LIGHT.strength,
    lightColour = NEW_LIGHT.colour,
}: Pick<Item, 'lightOn' | 'lightStrength' | 'lightColour'>): LightSettings {
    return { isOn: lightOn, strength: lightStrength, colour: lightColour };
}

/** Whether it is a lamp that is on. */
export function isLit(item: Item, models: LitModels): boolean {
    return isLamp(item, models) && lightOf(item).isOn;
}

/** The items, when all of them are lamps, and none otherwise. */
export function lampsOnly(items: Item[], models: LitModels): Item[] {
    return items.every((item) => isLamp(item, models)) ? items : [];
}

/**
 * Change the lamps among these items. The same list comes back when nothing
 * changed. Only what is changed is stored.
 */
export function setLight(
    items: Item[],
    ids: ReadonlySet<string>,
    models: LitModels,
    change: Partial<LightSettings>,
): Item[] {
    let isChanged = false;
    const strength =
        change.strength &&
        Math.round(
            Math.min(
                limits.lightStrength.max,
                Math.max(limits.lightStrength.min, change.strength),
            ),
        );

    const result = items.map((item) => {
        if (!ids.has(item.id) || !isLamp(item, models)) {
            return item;
        }

        const before = lightOf(item);
        const next: Item = { ...item };

        if (change.isOn !== undefined && change.isOn !== before.isOn) {
            next.lightOn = change.isOn;
        }

        if (strength && strength !== before.strength) {
            next.lightStrength = strength;
        }

        if (change.colour && change.colour !== before.colour) {
            next.lightColour = change.colour;
        }

        const after = lightOf(next);
        const isSame = (Object.keys(after) as (keyof LightSettings)[]).every(
            (key) => after[key] === before[key],
        );

        isChanged ||= !isSame;

        return isSame ? item : next;
    });

    return isChanged ? result : items;
}

/** Whether an item differs from another in nothing but its light. */
export function hasSameLook(a: Item, b: Item): boolean {
    const keys = Object.keys({ ...a, ...b }) as (keyof Item)[];

    return keys.every(
        (key) =>
            key === 'lightOn' ||
            key === 'lightStrength' ||
            key === 'lightColour' ||
            a[key] === b[key],
    );
}

/** Whether two lists differ in nothing but the light of the lamps in them. */
export function haveSameLook(a: readonly Item[], b: readonly Item[]): boolean {
    return (
        a.length === b.length &&
        a.every(
            (item, index) => item === b[index] || hasSameLook(item, b[index]),
        )
    );
}

/** Turn every lamp off when any is on, and all of them on otherwise. */
export function switchAllLamps(items: Item[], models: LitModels): Item[] {
    return setLight(items, new Set(items.map(({ id }) => id)), models, {
        isOn: !items.some((item) => isLit(item, models)),
    });
}

/**
 * Where the light of an item comes from. The bulb moves with the size of the
 * item, like every other part of its model.
 */
export function bulbOf(
    plan: Plan,
    item: Item,
    {
        width,
        depth,
        height,
        light,
    }: Pick<LibraryModel, 'width' | 'depth' | 'height'> & {
        light: NonNullable<LibraryModel['light']>;
    },
): Bulb {
    const [right, up, front] = light.at;

    return {
        point: onPlan(item, {
            x: (right * item.width) / width,
            y: (front * item.depth) / depth,
        }),
        height: bottomOf(plan, item) + (up * item.height) / height,
    };
}
