<?php

namespace Tests\Unit\Products;

use App\Products\Parts\CheckedParts;
use App\Products\Parts\PartGeometry;
use App\Products\Parts\RefusedParts;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * The check of a parts list. The answers in `docs/tests/parts-list/products`
 * were recorded from real calls, and the samples beside them are made up.
 */
class CheckedPartsTest extends TestCase
{
    private const string FOLDER = __DIR__.'/../../../docs/tests/parts-list/';

    #[DataProvider('products')]
    public function test_a_recorded_answer_passes(string $product): void
    {
        $recorded = self::read("products/{$product}/answer-1.json");
        $checked = self::check($recorded);

        $this->assertCount(count($recorded['parts']), $checked->parts);
        $this->assertNotEmpty($checked->top);

        // The names of the parts are not kept.
        $this->assertSame(['shape', 'size', 'position', 'rotation', 'color', 'radius', 'points'], array_keys($checked->parts[0]));
    }

    /**
     * @return iterable<string, array{string}>
     */
    public static function products(): iterable
    {
        foreach (['shelf', 'table', 'sofa', 'armchair', 'chair'] as $product) {
            yield $product => [$product];
        }
    }

    #[DataProvider('refused')]
    public function test_a_bad_list_is_refused(string $sample, string $reason): void
    {
        $this->expectException(RefusedParts::class);
        $this->expectExceptionMessage($reason);

        self::check(self::read("samples/{$sample}.json"));
    }

    /**
     * @return iterable<string, array{string, string}>
     */
    public static function refused(): iterable
    {
        yield 'colour' => ['bad-colour', 'color does not match'];
        yield 'below the floor' => ['below-floor', 'outside the size box on y'];
        yield 'unknown field' => ['extra-field', 'unknown key'];
        yield 'no list' => ['no-parts', 'wrong number of entries'];
        yield 'outside when turned' => ['outside-after-rotation', 'outside the size box on y'];
        yield 'outside' => ['outside-box', 'outside the size box on x'];
        yield 'text as a number' => ['text-as-number', 'wrong type'];
        yield 'too many' => ['too-many-parts', 'wrong number of entries'];
        yield 'unknown shape' => ['unknown-shape', 'not one of the allowed values'];
    }

    /**
     * @param  array<string, mixed>  $change
     */
    #[DataProvider('impossible')]
    public function test_a_shape_that_cannot_be_built_is_refused(array $change, string $reason): void
    {
        $this->expectException(RefusedParts::class);
        $this->expectExceptionMessage($reason);

        CheckedParts::from(['parts' => [self::part(), self::part($change)]], 1000, 600, 800);
    }

    /**
     * @return iterable<string, array{array<string, mixed>, string}>
     */
    public static function impossible(): iterable
    {
        yield 'no height' => [['size' => [100, 0, 100]], 'bad size'];
        yield 'negative depth' => [['size' => [100, 100, -5]], 'bad size'];
        yield 'too small to keep' => [['size' => [100, 100, 0.001]], 'bad size'];
        yield 'a huge number' => [['rotation' => [0, 1e300, 0]], 'out of range'];
        yield 'negative rounding' => [['shape' => 'rounded_box', 'radius' => -1], 'bad radius'];
        yield 'a tube without thickness' => [['shape' => 'tube', 'points' => [[0, 0, 0], [9, 9, 9]]], 'bad radius'];
        yield 'a tube on one spot' => [['shape' => 'tube', 'radius' => 5, 'points' => [[1, 1, 1], [1, 1, 1]]], 'bad points'];
        yield 'a flat tube' => [['shape' => 'tube', 'radius' => 5, 'points' => [[1, 1], [2, 2]]], 'bad points'];
        yield 'a lathe through its axis' => [['shape' => 'lathe', 'points' => [[-5, 0], [5, 9]]], 'bad points'];
        yield 'a lathe without width' => [['shape' => 'lathe', 'points' => [[0, 0], [0, 9]]], 'bad points'];
        yield 'an outline on a line' => [['shape' => 'extrude', 'points' => [[0, 0], [5, 5], [9, 9]]], 'bad points'];
    }

    public function test_a_small_part_of_the_size_is_not_pulled_out_of_shape(): void
    {
        $this->expectException(RefusedParts::class);
        $this->expectExceptionMessage('too little');

        CheckedParts::from(['parts' => [self::part(['size' => [400, 800, 600]])]], 1000, 600, 800);
    }

    public function test_the_unused_values_of_a_shape_are_dropped(): void
    {
        $checked = CheckedParts::from(['parts' => [
            self::part(['color' => '#ABCDEF', 'radius' => 77, 'points' => [[1, 2]]]),
        ]], 1000, 600, 800);

        $this->assertSame(['#abcdef', 0.0, []], [$checked->parts[0]['color'], $checked->parts[0]['radius'], $checked->parts[0]['points']]);
    }

    /** The browser builds the same shapes, see `tests/js/partsModel.test.mjs`. */
    public function test_the_extent_of_a_part_is_that_of_the_built_shape(): void
    {
        $cases = json_decode((string) file_get_contents(__DIR__.'/../../fixtures/parts-extents.json'), true);

        foreach ($cases as $index => $case) {
            $solid = new PartGeometry($case['part']);

            foreach ([[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]] as $axis => [$x, $y, $z]) {
                $where = "{$index} {$case['part']['shape']} ".'xyz'[$axis];
                $this->assertEqualsWithDelta($case['max'][$axis], $solid->farthest([$x, $y, $z])[$axis], 0.5, $where);
                $this->assertEqualsWithDelta($case['min'][$axis], $solid->farthest([-$x, -$y, -$z])[$axis], 0.5, $where);
            }
        }
    }

    public function test_a_box_is_a_rectangle_and_a_round_table_an_oval(): void
    {
        $this->assertSame('rectangle', CheckedParts::from(['parts' => [self::part()]], 1000, 600, 800)->outline);
        $this->assertSame('oval', CheckedParts::from(['parts' => [
            self::part(['shape' => 'cylinder', 'size' => [1000, 40, 600], 'position' => [500, 780, 300]]),
            self::part(['size' => [80, 780, 80], 'position' => [500, 390, 300]]),
        ]], 1000, 600, 800)->outline);
    }

    /** A sofa with a chaise, in each of the four ways it can lie. */
    public function test_a_corner_where_nothing_stands_is_not_in_the_outline(): void
    {
        $corners = [
            // The free corner, and the outline that is left.
            'front left' => [500, 250, 850, 500, [[0, 0], [1, 0], [1, 1], [0.7, 1], [0.7, 0.5], [0, 0.5]]],
            'front right' => [500, 250, 150, 500, [[0, 0], [1, 0], [1, 0.5], [0.3, 0.5], [0.3, 1], [0, 1]]],
            'back left' => [500, 750, 850, 500, [[0.7, 0], [1, 0], [1, 1], [0, 1], [0, 0.5], [0.7, 0.5]]],
            'back right' => [500, 750, 150, 500, [[0, 0], [0.3, 0], [0.3, 0.5], [1, 0.5], [1, 1], [0, 1]]],
        ];

        foreach ($corners as $free => [$x, $z, $chaiseX, $chaiseZ, $expected]) {
            $outline = CheckedParts::from(['parts' => [
                self::part(['size' => [1000, 800, 500], 'position' => [$x, 400, $z]]),
                self::part(['size' => [300, 400, 1000], 'position' => [$chaiseX, 200, $chaiseZ]]),
            ]], 1000, 1000, 800)->outline;

            $this->assertEquals($expected, $outline, $free);
        }
    }

    public function test_the_parts_from_above_are_drawn_from_the_lowest_up(): void
    {
        $top = CheckedParts::from(['parts' => [
            self::part(['color' => '#111111', 'size' => [500, 100, 300], 'position' => [250, 750, 150]]),
            self::part(['color' => '#222222', 'size' => [1000, 700, 600], 'position' => [500, 350, 300]]),
        ]], 1000, 600, 800)->top;

        $this->assertEquals([
            ['color' => '#222222', 'points' => [[0, 0], [1, 0], [1, 1], [0, 1]]],
            ['color' => '#111111', 'points' => [[0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5]]],
        ], $top);
    }

    /**
     * A box that fills 1000 by 600 by 800 mm.
     *
     * @param  array<string, mixed>  $change
     * @return array<string, mixed>
     */
    private static function part(array $change = []): array
    {
        return [
            'name' => 'body', 'shape' => 'box', 'size' => [1000, 800, 600], 'position' => [500, 400, 300],
            'rotation' => [0, 0, 0], 'color' => '#808080', 'radius' => 0, 'points' => [], ...$change,
        ];
    }

    /**
     * @param  array<string, mixed>  $file
     */
    private static function check(array $file): CheckedParts
    {
        ['width' => $width, 'depth' => $depth, 'height' => $height] = $file['product'];

        return CheckedParts::from(['parts' => $file['parts']], $width, $depth, $height);
    }

    /**
     * @return array<string, mixed>
     */
    private static function read(string $file): array
    {
        return json_decode((string) file_get_contents(self::FOLDER.$file), true);
    }
}
