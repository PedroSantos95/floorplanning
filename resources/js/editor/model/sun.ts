import limits from './limits.json' with { type: 'json' };
import type { Plan, SunSettings } from './plan.ts';

/** Every value of the sun, with the defaults for those the home leaves out. */
export type Sun = Required<SunSettings>;

/** Where the sun stands, in degrees. */
export type SunPosition = {
    /** Above the horizon. Negative after sunset. */
    altitude: number;
    /** Clockwise from north: 90 is east and 180 is south. */
    azimuth: number;
};

/** A place to choose from. Its name is `sun.city_<id>` in `lang/en.json`. */
export type City<Id extends string = string> = {
    id: Id;
    latitude: number;
    longitude: number;
    timeZone: string;
};

/**
 * A home stores the coordinates only, and the time zone is found by them. So
 * never change the coordinates of a city, or homes there lose their clock.
 */
export const CITIES = [
    city('lisbon', 38.7223, -9.1393, 'Europe/Lisbon'),
    city('porto', 41.1579, -8.6291, 'Europe/Lisbon'),
    city('faro', 37.0194, -7.9304, 'Europe/Lisbon'),
    city('funchal', 32.6669, -16.9241, 'Atlantic/Madeira'),
    city('ponta_delgada', 37.7412, -25.6756, 'Atlantic/Azores'),
    city('madrid', 40.4168, -3.7038, 'Europe/Madrid'),
    city('london', 51.5074, -0.1278, 'Europe/London'),
    city('paris', 48.8566, 2.3522, 'Europe/Paris'),
    city('berlin', 52.52, 13.405, 'Europe/Berlin'),
    city('rome', 41.9028, 12.4964, 'Europe/Rome'),
    city('stockholm', 59.3293, 18.0686, 'Europe/Stockholm'),
    city('tromso', 69.6492, 18.9553, 'Europe/Oslo'),
    city('new_york', 40.7128, -74.006, 'America/New_York'),
    city('sao_paulo', -23.5505, -46.6333, 'America/Sao_Paulo'),
    city('sydney', -33.8688, 151.2093, 'Australia/Sydney'),
];

/** Without a date of its own a home shows today, whatever day that is. */
const DEFAULT_SUN: Omit<Sun, 'date'> = {
    northDeg: 0,
    latitude: CITIES[0].latitude,
    longitude: CITIES[0].longitude,
    timeMinutes: 12 * 60,
};

/** The sun of a home. `today` is the date where the user is. */
export function sunOf(plan: Plan, today: string = dateOf(new Date())): Sun {
    return { ...DEFAULT_SUN, date: today, ...plan.sun };
}

/**
 * Change some values of the sun. A value that is `undefined` goes back to its
 * default. Only what the user has set is stored.
 */
export function setSun(plan: Plan, change: Partial<SunSettings>): Plan {
    const entries = Object.entries({ ...plan.sun, ...change }).filter(
        ([, value]) => value !== undefined,
    );
    const before = Object.entries(plan.sun ?? {});

    if (
        entries.length === before.length &&
        entries.every(
            ([key, value]) => plan.sun?.[key as keyof SunSettings] === value,
        )
    ) {
        return plan;
    }

    const { sun: _, ...others } = plan;

    return entries.length > 0
        ? { ...others, sun: Object.fromEntries(entries) }
        : others;
}

/**
 * Whether two plans are the same but for the sun and the measurements, which
 * take no space in the home.
 */
export function hasSameShape(a: Plan, b: Plan): boolean {
    const { sun: _a, measurements: _c, ...shapeA } = a;
    const { sun: _b, measurements: _d, ...shapeB } = b;
    const keys = Object.keys({ ...shapeA, ...shapeB });

    return (keys as (keyof typeof shapeA)[]).every(
        (key) => shapeA[key] === shapeB[key],
    );
}

/** The city at the place of the sun, if it is one of the list. */
export function cityOf({
    latitude,
    longitude,
}: Pick<Sun, 'latitude' | 'longitude'>): (typeof CITIES)[number] | undefined {
    return CITIES.find(
        (known) => known.latitude === latitude && known.longitude === longitude,
    );
}

/**
 * A place that is known by its latitude alone. On this longitude the clock
 * follows the sun, which is highest around noon.
 */
export function placeAt(latitude: number): Pick<Sun, 'latitude' | 'longitude'> {
    return { latitude, longitude: 0 };
}

/** Reads `38.7`, `38,7`, `-33.9` and `33.9 S`. */
export function parseLatitude(text: string): number | undefined {
    const match = /^([+-]?)(\d+(?:[.,]\d+)?)\s*°?\s*([ns]?)$/i.exec(
        text.trim().replace('−', '-'),
    );

    if (!match || (match[1] && match[3])) {
        return undefined;
    }

    const isSouth = match[1] === '-' || match[3].toLowerCase() === 's';
    const size = Number(match[2].replace(',', '.'));
    const latitude = isSouth && size > 0 ? -size : size;

    return latitude >= limits.latitude.min && latitude <= limits.latitude.max
        ? latitude
        : undefined;
}

/** Whether a text is a day the server accepts, such as `2026-06-21`. */
export function isSunDate(text: string): boolean {
    const year = Number(text.slice(0, 4));
    const time = Date.parse(`${text}T00:00:00Z`);

    return (
        /^\d{4}-\d\d-\d\d$/.test(text) &&
        // The 30th of February would become a day in March.
        !Number.isNaN(time) &&
        new Date(time).toISOString().startsWith(text) &&
        year >= limits.sunYear.min &&
        year <= limits.sunYear.max
    );
}

/** The day a clock on the wall shows, such as `2026-06-21`. */
export function dateOf(now: Date): string {
    const pad = (value: number, length: number) =>
        String(value).padStart(length, '0');

    return [
        pad(now.getFullYear(), 4),
        pad(now.getMonth() + 1, 2),
        pad(now.getDate(), 2),
    ].join('-');
}

/** A direction from 0 up to 360, as a whole number of degrees. */
export function wholeTurn(degrees: number): number {
    return ((Math.round(degrees) % 360) + 360) % 360;
}

/** Where the sun of a home stands. */
export function sunPosition(sun: Sun): SunPosition {
    return positionAt(instantOf(sun), sun.latitude, sun.longitude);
}

/**
 * The direction from the home to the sun, of length 1. `x` and `y` are those of
 * the plan and `up` is the height. `northDeg` turns it, clockwise.
 */
export function sunDirection(
    { altitude, azimuth }: SunPosition,
    northDeg: number,
): { x: number; y: number; up: number } {
    const bearing = radians(azimuth + northDeg);
    const level = Math.cos(radians(altitude));

    return {
        x: Math.sin(bearing) * level,
        y: -Math.cos(bearing) * level,
        up: Math.sin(radians(altitude)),
    };
}

/**
 * The position of the sun from the "low precision" formulas of the Astronomical
 * Almanac. They are right to about a hundredth of a degree from 1950 to 2050.
 * The bending of light near the horizon is left out.
 *
 * @param instant milliseconds since 1970 in UTC.
 */
export function positionAt(
    instant: number,
    latitude: number,
    longitude: number,
): SunPosition {
    /** Days since noon on 1 January 2000. */
    const days = instant / 86_400_000 - 10_957.5;
    const anomaly = radians(357.529 + 0.98560028 * days);
    const ecliptic = radians(
        280.459 +
            0.98564736 * days +
            1.915 * Math.sin(anomaly) +
            0.02 * Math.sin(2 * anomaly),
    );
    const tilt = radians(23.439 - 0.00000036 * days);
    const ascension = Math.atan2(
        Math.cos(tilt) * Math.sin(ecliptic),
        Math.cos(ecliptic),
    );
    const declination = Math.asin(Math.sin(tilt) * Math.sin(ecliptic));
    const hour =
        radians(280.46061837 + 360.98564736629 * days + longitude) - ascension;
    const at = radians(latitude);
    const height =
        Math.sin(at) * Math.sin(declination) +
        Math.cos(at) * Math.cos(declination) * Math.cos(hour);
    const azimuth = Math.atan2(
        -Math.cos(declination) * Math.sin(hour),
        Math.sin(declination) * Math.cos(at) -
            Math.cos(declination) * Math.sin(at) * Math.cos(hour),
    );

    return {
        altitude: degrees(Math.asin(Math.max(-1, Math.min(1, height)))),
        azimuth: (degrees(azimuth) + 360) % 360,
    };
}

/** The moment at which the clock at the place shows the time of the sun. */
function instantOf({ date, timeMinutes, latitude, longitude }: Sun): number {
    const midnight = Date.parse(`${date}T00:00:00Z`);
    const timeZone = cityOf({ latitude, longitude })?.timeZone;
    const ahead = timeZone
        ? minutesAhead(timeZone, midnight + 12 * 3_600_000)
        : Math.round(longitude / 15) * 60;

    return midnight + (timeMinutes - ahead) * 60_000;
}

/** To make one takes about a millisecond, and a drag asks many times. */
const clocks = new Map<string, Intl.DateTimeFormat>();

/** How far the clocks of a time zone are ahead of UTC, with summer time. */
function minutesAhead(timeZone: string, instant: number): number {
    const clock =
        clocks.get(timeZone) ??
        new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' });

    clocks.set(timeZone, clock);

    // Such as `GMT+05:30`, or `GMT` alone.
    const name = clock
        .formatToParts(instant)
        .find(({ type }) => type === 'timeZoneName')?.value;
    const [, sign, hours, minutes] =
        /([+-])(\d\d):(\d\d)/.exec(name ?? '') ?? [];

    return sign
        ? (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes))
        : 0;
}

function city<Id extends string>(
    id: Id,
    latitude: number,
    longitude: number,
    timeZone: string,
): City<Id> {
    return { id, latitude, longitude, timeZone };
}

function radians(value: number): number {
    return (value * Math.PI) / 180;
}

function degrees(value: number): number {
    return (value * 180) / Math.PI;
}
