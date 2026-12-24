<?php

namespace App\Products\Parts;

use App\Ai\AnswerShape;

/**
 * A parts list from the AI after the check, with what the plan needs of it.
 *
 * The list is data from outside: only known shapes with numbers in range that
 * stay in the box of the product pass. What is kept is written anew here, so
 * the names of the parts and every value that a shape does not use are gone.
 *
 * @phpstan-type Shape 'box'|'rounded_box'|'cylinder'|'cone'|'sphere'|'lathe'|'tube'|'extrude'
 * @phpstan-type Answered array{name: string, shape: Shape, size: array{float, float, float}, position: array{float, float, float}, rotation: array{float, float, float}, color: string, radius: float, points: list<list<float>>}
 * @phpstan-type Part array{shape: Shape, size: array{float, float, float}, position: array{float, float, float}, rotation: array{float, float, float}, color: string, radius: float, points: list<list<float>>}
 * @phpstan-type Outline 'rectangle'|'oval'|list<array{float, float}>
 * @phpstan-type TopShape array{color: string, points: list<array{float, float}>}
 * @phpstan-type Bounds array{min: list<float>, max: list<float>}
 */
final readonly class CheckedParts
{
    public const array SHAPES = ['box', 'rounded_box', 'cylinder', 'cone', 'sphere', 'lathe', 'tube', 'extrude'];

    public const int MOST_PARTS = 60;

    public const int MOST_POINTS = 64;

    /** Far above any furniture, in millimetres and in degrees. */
    private const int LARGEST_NUMBER = 100_000;

    /** A part may stick out of the box so far: in millimetres, and as a share of the side. */
    private const int SLACK = 5;

    private const float SLACK_SHARE = 0.01;

    /** Parts that fill less of a side would be pulled out of shape to fill it. */
    private const float LEAST_FILLED = 0.5;

    /** Directions that the outline of the model is worked out for. */
    private const int OUTLINE_DIRECTIONS = 64;

    private const int TOP_DIRECTIONS = 24;

    /**
     * @param  list<Part>  $parts  in millimetres in the box of the product
     * @param  Outline  $outline  as `outline` of a library model
     * @param  list<TopShape>  $top  the parts from above, the lowest first, each from 0 to 1 over the width and the depth
     */
    private function __construct(public array $parts, public array|string $outline, public array $top) {}

    /**
     * @param  array<mixed>  $answer
     *
     * @throws RefusedParts
     */
    public static function from(array $answer, int $width, int $depth, int $height): self
    {
        $problem = (new AnswerShape(self::shape()))->problem(json_decode((string) json_encode($answer)));

        if ($problem !== null) {
            throw new RefusedParts($problem);
        }

        $parts = [];

        foreach (array_values($answer['parts']) as $index => $part) {
            $parts[] = self::tidied($part, $index);
        }

        $solids = array_map(fn (array $part): PartGeometry => new PartGeometry($part), $parts);
        $bounds = array_map(self::boundsOf(...), $solids);
        $box = [$width, $height, $depth];
        $whole = ['min' => [INF, INF, INF], 'max' => [-INF, -INF, -INF]];

        foreach ($bounds as $index => ['min' => $min, 'max' => $max]) {
            foreach ($box as $axis => $side) {
                $slack = max(self::SLACK, $side * self::SLACK_SHARE);

                // Turned around, so that a number that is none is refused too.
                if (! ($min[$axis] >= -$slack && $max[$axis] <= $side + $slack)) {
                    throw new RefusedParts("part {$index} is outside the size box on ".'xyz'[$axis]);
                }

                $whole['min'][$axis] = min($whole['min'][$axis], $min[$axis]);
                $whole['max'][$axis] = max($whole['max'][$axis], $max[$axis]);
            }
        }

        foreach ($box as $axis => $side) {
            if (! ($whole['max'][$axis] - $whole['min'][$axis] >= $side * self::LEAST_FILLED)) {
                throw new RefusedParts('the parts fill too little of the size box on '.'xyz'[$axis]);
            }
        }

        return new self(
            $parts,
            TopOutline::of($solids, $bounds, $whole, self::OUTLINE_DIRECTIONS),
            self::top($parts, $solids, $bounds, $whole),
        );
    }

    /**
     * The shape of the answer, as JSON Schema. It is the one that was tested in
     * `docs/tests/parts-list`.
     *
     * @return array<string, mixed>
     */
    public static function shape(): array
    {
        $number = ['type' => 'number'];
        $three = ['type' => 'array', 'items' => $number, 'minItems' => 3, 'maxItems' => 3];
        $properties = [
            'name' => ['type' => 'string'],
            'shape' => ['type' => 'string', 'enum' => self::SHAPES],
            'size' => $three,
            'position' => $three,
            'rotation' => $three,
            'color' => ['type' => 'string', 'pattern' => '^#[0-9a-fA-F]{6}$'],
            'radius' => $number,
            'points' => [
                'type' => 'array',
                'maxItems' => self::MOST_POINTS,
                'items' => ['type' => 'array', 'items' => $number, 'minItems' => 2, 'maxItems' => 3],
            ],
        ];

        return [
            'type' => 'object',
            'additionalProperties' => false,
            'required' => ['parts'],
            'properties' => [
                'parts' => [
                    'type' => 'array',
                    'minItems' => 1,
                    'maxItems' => self::MOST_PARTS,
                    'items' => [
                        'type' => 'object',
                        'additionalProperties' => false,
                        'required' => array_keys($properties),
                        'properties' => $properties,
                    ],
                ],
            ],
        ];
    }

    /**
     * @param  Answered  $part  that has the shape above
     * @return Part
     */
    private static function tidied(array $part, int $index): array
    {
        $fail = fn (string $why): RefusedParts => new RefusedParts("part {$index}: {$why}");
        array_walk_recursive($part, function (mixed $value) use ($fail): void {
            if (! is_string($value) && abs($value) > self::LARGEST_NUMBER) {
                throw $fail('a number is out of range');
            }
        });

        $shape = $part['shape'];
        // Points decide the form of these, so their size is not used.
        $length = ['lathe' => 2, 'tube' => 3, 'extrude' => 2][$shape] ?? null;
        $size = self::three($part['size']);
        $radius = in_array($shape, ['rounded_box', 'cone', 'tube'], true) ? round($part['radius'], 2) : 0.0;
        $points = $length === null ? [] : array_map(
            fn (array $point): array => array_map(fn (int|float $number): float => round($number, 2), $point),
            $part['points'],
        );

        if ($radius < 0 || ($shape === 'tube' && $radius <= 0)) {
            throw $fail('bad radius');
        }

        if ($length === null ? min(...$size) <= 0 : $shape === 'extrude' && $size[2] <= 0) {
            throw $fail('bad size');
        }

        foreach ($points as $point) {
            if (count($point) !== $length || ($shape === 'lathe' && $point[0] < 0)) {
                throw $fail('bad points');
            }
        }

        // A curve cannot pass the same place twice in a row.
        $points = array_values(array_filter(
            $points,
            fn (array $point, int $at): bool => $at === 0 || $point !== $points[$at - 1],
            ARRAY_FILTER_USE_BOTH,
        ));

        if (match ($shape) {
            'lathe' => count($points) < 2 || max(array_column($points, 0)) <= 0,
            'tube' => count($points) < 2,
            'extrude' => count($points) < 3 || self::isFlat($points),
            default => false,
        }) {
            throw $fail('bad points');
        }

        return [
            'shape' => $shape,
            'size' => match ($shape) {
                'lathe', 'tube' => [0.0, 0.0, 0.0],
                'extrude' => [0.0, 0.0, $size[2]],
                default => $size,
            },
            'position' => self::three($part['position']),
            'rotation' => self::three($part['rotation']),
            'color' => strtolower($part['color']),
            'radius' => $radius,
            'points' => $points,
        ];
    }

    /**
     * @param  array{int|float, int|float, int|float}  $numbers
     * @return array{float, float, float}
     */
    private static function three(array $numbers): array
    {
        return [round($numbers[0], 2), round($numbers[1], 2), round($numbers[2], 2)];
    }

    /**
     * Whether an outline has no area.
     *
     * @param  list<list<float>>  $points
     */
    private static function isFlat(array $points): bool
    {
        $area = 0.0;

        foreach ($points as $index => [$x, $y]) {
            [$nextX, $nextY] = $points[($index + 1) % count($points)];
            $area += $x * $nextY - $nextX * $y;
        }

        return abs($area) < 1;
    }

    /**
     * @return Bounds
     */
    private static function boundsOf(PartGeometry $solid): array
    {
        $min = $max = [];

        foreach ([[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]] as $axis => [$x, $y, $z]) {
            $min[] = $solid->farthest([-$x, -$y, -$z])[$axis];
            $max[] = $solid->farthest([$x, $y, $z])[$axis];
        }

        return ['min' => $min, 'max' => $max];
    }

    /**
     * @param  list<Part>  $parts
     * @param  list<PartGeometry>  $solids
     * @param  list<Bounds>  $bounds
     * @param  Bounds  $whole
     * @return list<TopShape>
     */
    private static function top(array $parts, array $solids, array $bounds, array $whole): array
    {
        $order = array_keys($parts);
        usort($order, fn (int $a, int $b): int => $bounds[$a]['max'][1] <=> $bounds[$b]['max'][1]);
        $top = [];

        foreach ($order as $index) {
            $points = TopOutline::hull([$solids[$index]], $whole, self::TOP_DIRECTIONS, digits: 4);

            // A thin plate that stands exactly upright has no area from above.
            if (count($points) > 2) {
                $top[] = ['color' => $parts[$index]['color'], 'points' => $points];
            }
        }

        return $top;
    }
}
