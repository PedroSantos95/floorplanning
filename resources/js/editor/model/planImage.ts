import type { Point } from './geometry.ts';
import { add, distance, middle, roundTo, scale, subtract } from './geometry.ts';
import limits from './limits.json' with { type: 'json' };
import type { Size } from './viewport.ts';

/**
 * How the plan image lies under the plan. It is saved as a whole, and the
 * server checks it in `app/Homes/PlacementDocument.php`. Change both together.
 */
export type ImagePlacement = {
    /** The centre of the image on the plan, in whole millimetres. */
    x: number;
    y: number;
    /** Degrees clockwise, from 0 up to but not including 360. */
    rotation: number;
    /**
     * Millimetres for each pixel of the stored file, which is `width` by
     * `height` pixels. Null until the user has set the scale.
     */
    mmPerPixel: number | null;
    /** Percent. */
    opacity: number;
    hidden: boolean;
};

/** A picture of a floor plan to draw over. A home has at most one. */
export type PlanImage = {
    id: number;
    url: string;
    /** Pixels of the stored file. */
    width: number;
    height: number;
    placement: ImagePlacement;
};

/** A plan image as the server sends it. */
export type StoredPlanImage = PlanImage & { placementVersion: number };

/** Without a scale, the longest side is shown as long as this. */
const UNSCALED_SIDE = 10_000;

/** Two points closer than this, in pixels, say too little about the scale. */
const MIN_PIXELS = 5;

/** What is shown: the real scale, or a stand-in until there is one. */
export function shownScale({ width, height, placement }: PlanImage): number {
    return placement.mmPerPixel ?? UNSCALED_SIDE / Math.max(width, height);
}

/**
 * Where a point of the image is on the plan, in millimetres and not rounded.
 * The point is in pixels from the top left corner of the image, before it is
 * turned. When it was found on a smaller or larger copy, give the size of that
 * copy as `size`.
 */
export function imageToPlan(
    image: PlanImage,
    point: Point,
    size: Size = image,
): Point {
    const fromCentre = {
        x: (point.x / size.width - 0.5) * image.width,
        y: (point.y / size.height - 0.5) * image.height,
    };

    return add(
        image.placement,
        turn(scale(fromCentre, shownScale(image)), image.placement.rotation),
    );
}

/** The point of the image, in pixels of the stored file, at a point of the plan. */
export function planToImage(image: PlanImage, point: Point): Point {
    const fromCentre = scale(
        turn(subtract(point, image.placement), -image.placement.rotation),
        1 / shownScale(image),
    );

    return add(fromCentre, { x: image.width / 2, y: image.height / 2 });
}

/** The corners on the plan, clockwise from the top left one of the picture. */
export function imageCorners(image: PlanImage): Point[] {
    const { width, height } = image;

    return [
        { x: 0, y: 0 },
        { x: width, y: 0 },
        { x: width, y: height },
        { x: 0, y: height },
    ].map((corner) => imageToPlan(image, corner));
}

/** Whether a point of the plan is on the image. */
export function isOnImage(image: PlanImage, point: Point): boolean {
    const { x, y } = planToImage(image, point);

    return x >= 0 && y >= 0 && x <= image.width && y <= image.height;
}

/** The real distance between two points of the image, once it has a scale. */
export function measureOnImage(
    { placement }: PlanImage,
    start: Point,
    end: Point,
): number | undefined {
    return placement.mmPerPixel === null
        ? undefined
        : distance(start, end) * placement.mmPerPixel;
}

export type ScaleRefusal = 'too_close' | 'scale_outside';

/**
 * Set the scale from two points of the image, in pixels, and the real distance
 * between them. The place between the two points stays where it is on the plan.
 */
export function setImageScale(
    image: PlanImage,
    start: Point,
    end: Point,
    millimetres: number,
): PlanImage | ScaleRefusal {
    const pixels = distance(start, end);

    if (pixels < MIN_PIXELS) {
        return 'too_close';
    }

    const mmPerPixel = millimetres / pixels;
    const { min, max } = limits.planImageScale;

    if (mmPerPixel < min || mmPerPixel > max) {
        return 'scale_outside';
    }

    const fixed = middle(start, end);
    const scaled = change(image, { mmPerPixel });
    const moved = subtract(
        imageToPlan(image, fixed),
        imageToPlan(scaled, fixed),
    );

    return moveImage(scaled, add(image.placement, moved));
}

/** Put the centre of the image at a point of the plan. */
export function moveImage(image: PlanImage, { x, y }: Point): PlanImage {
    const { min, max } = limits.coordinate;
    const within = (value: number) =>
        Math.min(max, Math.max(min, roundTo(value)));

    return change(image, { x: within(x), y: within(y) });
}

/** Turn the image around its centre, to a tenth of a degree. */
export function rotateImage(image: PlanImage, degrees: number): PlanImage {
    // Rounding can end at a full turn, so it comes first.
    const tenths = ((Math.round(degrees * 10) % 3600) + 3600) % 3600;

    return change(image, { rotation: tenths / 10 });
}

export function setImageOpacity(image: PlanImage, percent: number): PlanImage {
    const { min, max } = limits.planImageOpacity;

    return change(image, {
        opacity: Math.min(max, Math.max(min, Math.round(percent))),
    });
}

export function setImageHidden(image: PlanImage, hidden: boolean): PlanImage {
    return change(image, { hidden });
}

/** Read degrees such as `90`, `-1.5` or `2,5°`. */
export function parseDegrees(text: string): number | undefined {
    const [, digits] = /^\s*([-+]?\d+(?:[.,]\d+)?)\s*°?\s*$/.exec(text) ?? [];
    const degrees = Number(digits?.replace(',', '.'));

    return Math.abs(degrees) <= 360 ? degrees : undefined;
}

/** The same image when nothing changes, so that it is not a step in undo. */
function change(image: PlanImage, changes: Partial<ImagePlacement>): PlanImage {
    const placement = { ...image.placement, ...changes };
    const isSame = (Object.keys(placement) as (keyof ImagePlacement)[]).every(
        (key) => placement[key] === image.placement[key],
    );

    return isSame ? image : { ...image, placement };
}

/** Turn a point around the origin, clockwise on the screen. */
function turn({ x, y }: Point, degrees: number): Point {
    const radians = (degrees * Math.PI) / 180;
    const [sin, cos] = [Math.sin(radians), Math.cos(radians)];

    return { x: x * cos - y * sin, y: x * sin + y * cos };
}
