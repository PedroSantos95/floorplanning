<?php

namespace App\Products\Parts;

/**
 * How far one part reaches in a direction, with its rotation. That says where
 * the built shape is without building it, also where its points decide the form.
 *
 * The browser builds the same shapes in `resources/js/editor/view3d/partsModel.ts`.
 * `tests/fixtures/parts-extents.json` holds both to the same answers.
 *
 * @phpstan-import-type Part from CheckedParts
 *
 * @phpstan-type Vector array{float, float, float}
 */
final readonly class PartGeometry
{
    /** Points on a tube between two of its given points. */
    private const int STEPS = 24;

    /** @var array{Vector, Vector, Vector} the rows of the rotation */
    private array $turn;

    /** @var list<array{Vector, Vector}> the middle line of a tube, with its direction */
    private array $bar;

    /**
     * @param  Part  $part
     */
    public function __construct(private array $part)
    {
        [$x, $y, $z] = array_map(deg2rad(...), $part['rotation']);
        [$a, $b, $c, $d, $e, $f] = [cos($x), sin($x), cos($y), sin($y), cos($z), sin($z)];

        // An Euler angle in XYZ order, as Three.js turns it.
        $this->turn = [
            [$c * $e, -$c * $f, $d],
            [$a * $f + $b * $e * $d, $a * $e - $b * $f * $d, -$b * $c],
            [$b * $f - $a * $e * $d, $b * $e + $a * $f * $d, $a * $c],
        ];
        $this->bar = $part['shape'] === 'tube' ? self::barThrough($part['points']) : [];
    }

    /**
     * The point of the part that lies farthest in a direction.
     *
     * @param  Vector  $direction  of length 1
     * @return Vector
     */
    public function farthest(array $direction): array
    {
        $local = [];

        foreach ([0, 1, 2] as $axis) {
            $local[] = $this->turn[0][$axis] * $direction[0]
                + $this->turn[1][$axis] * $direction[1]
                + $this->turn[2][$axis] * $direction[2];
        }

        $point = $this->farthestInside($local);
        $found = [];

        foreach ([0, 1, 2] as $axis) {
            $found[] = $this->part['position'][$axis] + self::dot($this->turn[$axis], $point);
        }

        return [$found[0], $found[1], $found[2]];
    }

    /**
     * The same before the part is turned and put in its place.
     *
     * @param  Vector  $d
     * @return Vector
     */
    private function farthestInside(array $d): array
    {
        [$width, $height, $depth] = $this->part['size'];
        $radius = $this->part['radius'];
        $points = $this->part['points'];

        return match ($this->part['shape']) {
            'box' => self::corner($d, $width / 2, $height / 2, $depth / 2),
            'rounded_box' => self::onRoundedBox($d, $width, $height, $depth, $radius),
            'cylinder' => self::onRing($d, $width / 2, $depth / 2, self::side($d[1]) * $height / 2),
            'cone' => self::farther(
                $d,
                self::onRing($d, $width / 2, $depth / 2, -$height / 2),
                self::onRing($d, $radius, $radius * $depth / $width, $height / 2),
            ),
            'sphere' => self::onEllipsoid($d, $width / 2, $height / 2, $depth / 2),
            'lathe' => self::farther($d, ...array_map(
                fn (array $point): array => self::onRing($d, $point[0], $point[0], $point[1]),
                $points,
            )),
            'tube' => self::farther($d, ...array_map(
                fn (array $at): array => self::onDisc($d, $at[0], $at[1], $radius),
                $this->bar,
            )),
            'extrude' => self::farther($d, ...array_map(
                fn (array $point): array => [$point[0], $point[1], self::side($d[2]) * $depth / 2],
                $points,
            )),
        };
    }

    private static function side(float $value): int
    {
        return $value < 0 ? -1 : 1;
    }

    /**
     * @param  Vector  $a
     * @param  Vector  $b
     */
    private static function dot(array $a, array $b): float
    {
        return $a[0] * $b[0] + $a[1] * $b[1] + $a[2] * $b[2];
    }

    /**
     * @param  Vector  $d
     * @param  Vector  ...$points
     * @return Vector
     */
    private static function farther(array $d, array ...$points): array
    {
        $best = [0.0, 0.0, 0.0];
        $most = -INF;

        foreach ($points as $point) {
            $reach = self::dot($d, $point);

            if ($reach > $most) {
                [$best, $most] = [$point, $reach];
            }
        }

        return $best;
    }

    /**
     * @param  Vector  $d
     * @return Vector
     */
    private static function corner(array $d, float $x, float $y, float $z): array
    {
        return [self::side($d[0]) * $x, self::side($d[1]) * $y, self::side($d[2]) * $z];
    }

    /**
     * @param  Vector  $d
     * @return Vector
     */
    private static function onRoundedBox(array $d, float $width, float $height, float $depth, float $radius): array
    {
        $round = self::roundingOf($width, $height, $depth, $radius);
        $corner = self::corner($d, $width / 2 - $round, $height / 2 - $round, $depth / 2 - $round);

        return [$corner[0] + $round * $d[0], $corner[1] + $round * $d[1], $corner[2] + $round * $d[2]];
    }

    /** As large as the box allows. */
    private static function roundingOf(float $width, float $height, float $depth, float $radius): float
    {
        return min($radius, min($width, $height, $depth) / 2);
    }

    /**
     * On an oval that lies flat at a height.
     *
     * @param  Vector  $d
     * @return Vector
     */
    private static function onRing(array $d, float $x, float $z, float $height): array
    {
        $length = hypot($x * $d[0], $z * $d[2]);

        return $length < 1e-9
            ? [$x, $height, 0.0]
            : [$x * $x * $d[0] / $length, $height, $z * $z * $d[2] / $length];
    }

    /**
     * @param  Vector  $d
     * @return Vector
     */
    private static function onEllipsoid(array $d, float $x, float $y, float $z): array
    {
        $length = sqrt(($x * $d[0]) ** 2 + ($y * $d[1]) ** 2 + ($z * $d[2]) ** 2);

        return [$x * $x * $d[0] / $length, $y * $y * $d[1] / $length, $z * $z * $d[2] / $length];
    }

    /**
     * On a disc that stands across a line.
     *
     * @param  Vector  $d
     * @param  Vector  $middle
     * @param  Vector  $line  of length 1
     * @return Vector
     */
    private static function onDisc(array $d, array $middle, array $line, float $radius): array
    {
        $along = self::dot($d, $line);
        $across = [$d[0] - $along * $line[0], $d[1] - $along * $line[1], $d[2] - $along * $line[2]];
        $length = sqrt(self::dot($across, $across));

        if ($length < 1e-9) {
            return $middle;
        }

        return [
            $middle[0] + $radius * $across[0] / $length,
            $middle[1] + $radius * $across[1] / $length,
            $middle[2] + $radius * $across[2] / $length,
        ];
    }

    /**
     * The smooth line through points: the centripetal Catmull-Rom curve, as
     * `CatmullRomCurve3` of Three.js draws it.
     *
     * @param  list<list<float>>  $points
     * @return list<array{Vector, Vector}>
     */
    private static function barThrough(array $points): array
    {
        $last = count($points) - 1;
        $before = self::beyond($points[0], $points[1]);
        $after = self::beyond($points[$last], $points[$last - 1]);
        $bar = [];

        for ($index = 0; $index < $last; $index++) {
            $four = [$points[$index - 1] ?? $before, $points[$index], $points[$index + 1], $points[$index + 2] ?? $after];
            $terms = self::curve(...$four);

            for ($step = $index === 0 ? 0 : 1; $step <= self::STEPS; $step++) {
                $t = $step / self::STEPS;
                $at = $line = [];

                foreach ($terms as [$c0, $c1, $c2, $c3]) {
                    $at[] = $c0 + $t * ($c1 + $t * ($c2 + $t * $c3));
                    $line[] = $c1 + $t * (2 * $c2 + $t * 3 * $c3);
                }

                $length = max(1e-9, sqrt($line[0] ** 2 + $line[1] ** 2 + $line[2] ** 2));
                $bar[] = [
                    [$at[0], $at[1], $at[2]],
                    [$line[0] / $length, $line[1] / $length, $line[2] / $length],
                ];
            }
        }

        return $bar;
    }

    /**
     * @param  list<float>  $end
     * @param  list<float>  $next
     * @return list<float>
     */
    private static function beyond(array $end, array $next): array
    {
        return array_map(fn (float $a, float $b): float => 2 * $a - $b, $end, $next);
    }

    /**
     * The terms of the curve between the second and the third point, per axis.
     *
     * @param  list<float>  $p0
     * @param  list<float>  $p1
     * @param  list<float>  $p2
     * @param  list<float>  $p3
     * @return list<array{float, float, float, float}>
     */
    private static function curve(array $p0, array $p1, array $p2, array $p3): array
    {
        $gap = fn (array $a, array $b): float => (($a[0] - $b[0]) ** 2 + ($a[1] - $b[1]) ** 2 + ($a[2] - $b[2]) ** 2) ** 0.25;
        [$dt0, $dt1, $dt2] = [$gap($p0, $p1), $gap($p1, $p2), $gap($p2, $p3)];
        $dt1 = $dt1 < 1e-4 ? 1.0 : $dt1;
        $dt0 = $dt0 < 1e-4 ? $dt1 : $dt0;
        $dt2 = $dt2 < 1e-4 ? $dt1 : $dt2;

        return array_map(function (float $x0, float $x1, float $x2, float $x3) use ($dt0, $dt1, $dt2): array {
            $from = $dt1 * (($x1 - $x0) / $dt0 - ($x2 - $x0) / ($dt0 + $dt1) + ($x2 - $x1) / $dt1);
            $to = $dt1 * (($x2 - $x1) / $dt1 - ($x3 - $x1) / ($dt1 + $dt2) + ($x3 - $x2) / $dt2);

            return [$x1, $from, -3 * $x1 + 3 * $x2 - 2 * $from - $to, 2 * $x1 - 2 * $x2 + $from + $to];
        }, $p0, $p1, $p2, $p3);
    }
}
