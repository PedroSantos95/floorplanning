import names from './productColours.json' with { type: 'json' };

/*
 * The colour of a product, from the words of the shop or from its photo. Colours
 * are texts such as `#3c66a0`, as in `Item`.
 */

type Rgb = [number, number, number];

/** A pixel with every part above this is background. */
const NEAR_WHITE = 232;

/** With less than this beside the background, the product itself is white. */
const LEAST_SHARE = 0.04;

/** The colour of a white product, whose photo is nearly all background. */
const WHITE = names.white;

const SHADES: Record<string, { towards: Rgb; by: number }> = {
    light: { towards: [255, 255, 255], by: 0.4 },
    pale: { towards: [255, 255, 255], by: 0.5 },
    dark: { towards: [0, 0, 0], by: 0.4 },
    deep: { towards: [0, 0, 0], by: 0.3 },
};

/**
 * Read a colour such as "Dark blue", "Off-white" or "Gunnared beige". Of several
 * the first counts, which shops use for the largest part. The last word of a
 * pair is the colour, so "Navy blue" and "Slate grey" stay what they are called.
 */
export function namedColour(text: string | null): string | undefined {
    const [first] = (text ?? '')
        .split(/[/,;+&]|\s(?:and|with)\s/i)
        .filter((part) => colourWords(part).some(isName));

    if (first === undefined) {
        return undefined;
    }

    const words = colourWords(first);
    const known = words.filter(isName);
    // The more exact word of "navy blue" comes first.
    const colour = names[known[0]];
    const shade = words.map((word) => SHADES[word]).find(Boolean);

    return shade ? toText(mix(toRgb(colour), shade.towards, shade.by)) : colour;
}

/**
 * The main colour of a photo, from its pixels as a canvas gives them: four
 * numbers for each. The near-white background of most product photos is left
 * out.
 */
export function mainColour(pixels: ArrayLike<number>): string | undefined {
    const groups = new Map<number, { count: number; sum: Rgb }>();
    let seen = 0;
    let coloured = 0;

    for (let at = 0; at + 3 < pixels.length; at += 4) {
        const [red, green, blue, alpha] = [
            pixels[at],
            pixels[at + 1],
            pixels[at + 2],
            pixels[at + 3],
        ];

        if (alpha < 128) {
            continue;
        }

        seen++;

        if (Math.min(red, green, blue) >= NEAR_WHITE) {
            continue;
        }

        coloured++;

        // Colours that differ little are one group: 8 steps for each part.
        const key = ((red >> 5) << 6) | ((green >> 5) << 3) | (blue >> 5);
        const group = groups.get(key) ?? { count: 0, sum: [0, 0, 0] };

        group.count++;
        group.sum = [
            group.sum[0] + red,
            group.sum[1] + green,
            group.sum[2] + blue,
        ];
        groups.set(key, group);
    }

    if (seen === 0) {
        return undefined;
    }

    if (coloured < seen * LEAST_SHARE) {
        return WHITE;
    }

    const { count, sum } = [...groups.values()].reduce((most, group) =>
        group.count > most.count ? group : most,
    );

    return toText(sum.map((part) => part / count) as Rgb);
}

function colourWords(text: string): string[] {
    return text.toLowerCase().match(/[a-z]+/g) ?? [];
}

function isName(word: string): word is keyof typeof names {
    return Object.hasOwn(names, word);
}

function mix(from: Rgb, to: Rgb, by: number): Rgb {
    return from.map((part, i) => part + (to[i] - part) * by) as Rgb;
}

function toRgb(colour: string): Rgb {
    return [1, 3, 5].map((at) =>
        Number.parseInt(colour.slice(at, at + 2), 16),
    ) as Rgb;
}

function toText(colour: Rgb): string {
    return `#${colour
        .map((part) => Math.round(part).toString(16).padStart(2, '0'))
        .join('')}`;
}
