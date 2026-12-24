<?php

namespace App\Products\Parts;

/**
 * The shape of the parts as seen from above, in numbers from 0 to 1: from left
 * to right over the width, and from the back to the front over the depth.
 *
 * It is the outline that `resources/js/editor/model/outline.ts` takes from a
 * library model, so custom models get the same fit checks and snapping.
 *
 * @phpstan-import-type Bounds from CheckedParts
 * @phpstan-import-type Outline from CheckedParts
 *
 * @phpstan-type Points list<array{float, float}>
 */
final class TopOutline
{
    /** Points that lie closer to the line between their neighbours are left out, in millimetres. */
    private const float STRAIGHT = 0.3;

    /** A free corner counts from this share of both sides, this length in millimetres and this share of the area. */
    private const float LEAST_SHARE = 0.1;

    private const int LEAST_SIDE = 100;

    private const float LEAST_AREA = 0.05;

    /** An outline that covers this much is a rectangle. */
    private const float RECTANGLE = 0.99;

    /** An outline this close to an oval is one. */
    private const float OVAL = 0.01;

    /**
     * The line around all parts. It goes straight past gaps, as between the legs
     * of a table, but not over a corner where nothing stands.
     *
     * @param  list<PartGeometry>  $solids
     * @param  list<Bounds>  $bounds
     * @param  Bounds  $whole
     * @return Outline
     */
    public static function of(array $solids, array $bounds, array $whole, int $directions): array|string
    {
        $points = self::hull($solids, $whole, $directions, digits: 5);

        if (array_all($points, fn (array $point): bool => abs(hypot($point[0] - 0.5, $point[1] - 0.5) * 2 - 1) < self::OVAL) && count($points) > 8) {
            return 'oval';
        }

        $points = self::withoutFreeCorners($points, $bounds, $whole);

        return self::areaOf($points) >= self::RECTANGLE ? 'rectangle' : $points;
    }

    /**
     * Clockwise as seen on the plan, from the back, without corners that bend
     * inwards.
     *
     * @param  list<PartGeometry>  $solids
     * @param  Bounds  $whole
     * @return Points
     */
    public static function hull(array $solids, array $whole, int $directions, int $digits): array
    {
        $around = [];

        for ($step = 0; $step < $directions; $step++) {
            // From the corner at the back left.
            $angle = deg2rad(-135 + 360 * $step / $directions);
            $direction = [cos($angle), 0.0, sin($angle)];
            $best = null;
            $most = -INF;

            foreach ($solids as $solid) {
                $point = $solid->farthest($direction);
                $reach = $point[0] * $direction[0] + $point[2] * $direction[2];

                if ($reach > $most) {
                    [$best, $most] = [$point, $reach];
                }
            }

            if ($best !== null) {
                $around[] = [$best[0], $best[2]];
            }
        }

        [$left, $back] = [$whole['min'][0], $whole['min'][2]];
        [$width, $depth] = [$whole['max'][0] - $left, $whole['max'][2] - $back];
        $share = fn (float $length, float $side): float => round(max(0.0, min(1.0, $length / $side)), $digits);

        return self::fromTheBack(array_map(
            fn (array $point): array => [$share($point[0] - $left, $width), $share($point[1] - $back, $depth)],
            self::onlyCorners($around),
        ));
    }

    /**
     * @param  Points  $points
     * @return Points
     */
    private static function onlyCorners(array $points): array
    {
        do {
            $before = count($points);

            foreach (array_keys($points) as $index) {
                $count = count($points);

                if ($count < 3) {
                    break;
                }

                [$px, $py] = $points[($index - 1 + $count) % $count];
                [$x, $y] = $points[$index];
                [$nx, $ny] = $points[($index + 1) % $count];
                $length = hypot($nx - $px, $ny - $py);
                $away = $length < self::STRAIGHT
                    ? hypot($x - $px, $y - $py)
                    : abs(($nx - $px) * ($y - $py) - ($ny - $py) * ($x - $px)) / $length;

                if ($away < self::STRAIGHT) {
                    array_splice($points, $index, 1);

                    break;
                }
            }
        } while (count($points) < $before);

        return $points;
    }

    /**
     * Cut away the corners of the box where nothing stands, such as beside a
     * chaise. The largest rectangle that no part reaches into is cut out.
     *
     * @param  Points  $points
     * @param  list<Bounds>  $bounds
     * @param  Bounds  $whole
     * @return Points
     */
    private static function withoutFreeCorners(array $points, array $bounds, array $whole): array
    {
        [$width, $depth] = [$whole['max'][0] - $whole['min'][0], $whole['max'][2] - $whole['min'][2]];
        $corners = [];

        foreach ([false, true] as $isRight) {
            foreach ([false, true] as $isFront) {
                // How far each part stays from the two sides of this corner.
                $gaps = array_map(fn (array $part): array => [
                    ($isRight ? $whole['max'][0] - $part['max'][0] : $part['min'][0] - $whole['min'][0]) / $width,
                    ($isFront ? $whole['max'][2] - $part['max'][2] : $part['min'][2] - $whole['min'][2]) / $depth,
                ], $bounds);
                $best = [0.0, 0.0];

                foreach ($gaps as [$across]) {
                    $along = min(array_map(fn (array $gap): float => $gap[0] < $across - 1e-9 ? $gap[1] : 1.0, $gaps));

                    if ($across * $along > $best[0] * $best[1]) {
                        $best = [$across, $along];
                    }
                }

                [$across, $along] = $best;

                if (
                    min($across, $along) >= self::LEAST_SHARE
                    && $across * $width >= self::LEAST_SIDE
                    && $along * $depth >= self::LEAST_SIDE
                    && $across * $along >= self::LEAST_AREA
                ) {
                    $corners[] = [$isRight, $isFront, $across, $along];
                }
            }
        }

        usort($corners, fn (array $a, array $b): int => $b[2] * $b[3] <=> $a[2] * $a[3]);
        $cut = [];

        foreach ($corners as $corner) {
            $isApart = array_all($cut, fn (array $other): bool => ($corner[0] !== $other[0] && $corner[2] + $other[2] < 1)
                || ($corner[1] !== $other[1] && $corner[3] + $other[3] < 1));

            if ($isApart) {
                $points = self::withoutCorner($points, ...$corner);
                $cut[] = $corner;
            }
        }

        return $points;
    }

    /**
     * @param  Points  $points
     * @return Points
     */
    private static function withoutCorner(array $points, bool $isRight, bool $isFront, float $across, float $along): array
    {
        $x = $isRight ? 1 - $across : $across;
        $y = $isFront ? 1 - $along : $along;
        // Where the lines from the inner corner to the two sides leave the outline.
        $sideways = self::hit($points, $x, $y, $isRight ? 1 : -1, 0);
        $lengthways = self::hit($points, $x, $y, 0, $isFront ? 1 : -1);

        if ($sideways === null || $lengthways === null) {
            return $points;
        }

        // Clockwise, one of them comes before the corner and one after it.
        [[$from, $start], [$to, $end]] = $isRight === $isFront ? [$sideways, $lengthways] : [$lengthways, $sideways];
        $count = count($points);
        $kept = [$end];

        for ($step = 1; $step <= $count; $step++) {
            $index = ($to + $step) % $count;
            $kept[] = $points[$index];

            if ($index === $from) {
                break;
            }
        }

        $kept[] = $start;
        $kept[] = [round($x, 5), round($y, 5)];

        return self::fromTheBack(self::withoutRepeats($kept));
    }

    /**
     * Where a line from a point first meets the outline: the index of the side,
     * which starts at the corner with that index, and the place.
     *
     * @param  Points  $points
     * @return array{int, array{float, float}}|null
     */
    private static function hit(array $points, float $x, float $y, int $dx, int $dy): ?array
    {
        $found = null;
        $nearest = INF;
        // Along the line, and across it.
        [$axis, $other, $at, $line, $sign] = $dx !== 0 ? [0, 1, $x, $y, $dx] : [1, 0, $y, $x, $dy];

        foreach ($points as $index => $start) {
            $end = $points[($index + 1) % count($points)];

            if (($start[$other] <= $line) === ($end[$other] <= $line)) {
                continue;
            }

            $t = ($line - $start[$other]) / ($end[$other] - $start[$other]);
            $place = $start[$axis] + $t * ($end[$axis] - $start[$axis]);
            $distance = ($place - $at) * $sign;

            if ($distance > 1e-6 && $distance < $nearest) {
                $nearest = $distance;
                $found = [$index, $dx !== 0 ? [round($place, 5), round($line, 5)] : [round($line, 5), round($place, 5)]];
            }
        }

        return $found;
    }

    /**
     * @param  Points  $points
     * @return Points
     */
    private static function withoutRepeats(array $points): array
    {
        return array_values(array_filter(
            $points,
            fn (array $point, int $index): bool => $point !== $points[($index + 1) % count($points)],
            ARRAY_FILTER_USE_BOTH,
        ));
    }

    /**
     * @param  Points  $points
     * @return Points
     */
    private static function fromTheBack(array $points): array
    {
        $first = 0;

        foreach ($points as $index => $point) {
            if ([$point[1], $point[0]] < [$points[$first][1], $points[$first][0]]) {
                $first = $index;
            }
        }

        return [...array_slice($points, $first), ...array_slice($points, 0, $first)];
    }

    /**
     * @param  Points  $points
     */
    private static function areaOf(array $points): float
    {
        $area = 0.0;

        foreach ($points as $index => [$x, $y]) {
            [$nextX, $nextY] = $points[($index + 1) % count($points)];
            $area += $x * $nextY - $nextX * $y;
        }

        return abs($area) / 2;
    }
}
