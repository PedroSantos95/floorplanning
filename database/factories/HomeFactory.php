<?php

namespace Database\Factories;

use App\Models\Home;
use App\Models\User;
use App\Models\Variant;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Arr;
use Illuminate\Support\Str;

/**
 * @extends Factory<Home>
 */
class HomeFactory extends Factory
{
    /**
     * Define the model's default state: an empty plan and one variant.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'user_id' => User::factory(),
            'name' => fake()->streetName(),
        ];
    }

    /**
     * Give every home the variant it always has.
     */
    public function configure(): static
    {
        return $this->afterCreating(function (Home $home): void {
            if ($home->variants()->doesntExist()) {
                Variant::factory()->for($home)->create();
            }
        });
    }

    /**
     * Store this plan. `plan()` builds one from corners and walls.
     *
     * @param  array<string, mixed>  $plan
     */
    public function withPlan(array $plan): static
    {
        return $this->state(['plan' => $plan]);
    }

    /**
     * Draw one closed room, by default 4.20 m by 3.50 m along the middle of
     * its walls.
     */
    public function withRoom(int $width = 4200, int $depth = 3500): static
    {
        return $this->withPlan(self::plan(
            [[0, 0], [$width, 0], [$width, $depth], [0, $depth]],
            [[0, 1], [1, 2], [2, 3], [3, 0]],
        ));
    }

    /**
     * Draw a home that is large enough to test speed: 42 rooms with 100 walls
     * and 40 doors and windows. The outer walls are thicker, some inner walls
     * are lower, and three loose walls stand at an angle.
     */
    public function large(): static
    {
        [$columns, $rows, $width, $depth] = [7, 6, 4000, 3500];
        $corner = fn (int $column, int $row): int => $row * ($columns + 1) + $column;
        $corners = $walls = $sizes = $openings = [];

        for ($row = 0; $row <= $rows; $row++) {
            for ($column = 0; $column <= $columns; $column++) {
                $corners[] = [$column * $width, $row * $depth];
            }
        }

        $addWall = function (int $start, int $end, bool $isOuter) use (&$walls, &$sizes): void {
            $sizes[] = match (true) {
                $isOuter => ['thickness' => 300, 'height' => 2700],
                count($walls) % 9 === 0 => ['thickness' => 70, 'height' => 1200],
                default => ['thickness' => 100, 'height' => 2500],
            };
            $walls[] = [$start, $end];
        };

        for ($row = 0; $row <= $rows; $row++) {
            for ($column = 0; $column < $columns; $column++) {
                $addWall($corner($column, $row), $corner($column + 1, $row), $row === 0 || $row === $rows);
            }
        }

        for ($column = 0; $column <= $columns; $column++) {
            for ($row = 0; $row < $rows; $row++) {
                $addWall($corner($column, $row), $corner($column, $row + 1), $column === 0 || $column === $columns);
            }
        }

        foreach ([$corner(1, 1), $corner(3, 3), $corner(5, 4)] as $start) {
            $corners[] = [$corners[$start][0] + 1500, $corners[$start][1] + 1100];
            $addWall($start, count($corners) - 1, false);
        }

        // Windows in the outer walls and doors in the inner ones.
        foreach ($sizes as $wall => ['thickness' => $thickness, 'height' => $height]) {
            if (count($openings) < 40 && $height > 2000 && $wall < 97) {
                $openings[] = $thickness === 300
                    ? ['wall' => $wall, 'offset' => 1700, 'type' => 'window', 'width' => 1200, 'height' => 1200, 'sill' => 900]
                    : ['wall' => $wall, 'offset' => 1200, 'type' => 'door', 'width' => 800, 'height' => 2000, 'sill' => 0, 'hinge' => 'left', 'swing' => 'right'];
            }
        }

        $plan = self::plan($corners, $walls, $openings);
        $plan['walls'] = array_map(
            fn (array $wall, array $size): array => [...$wall, ...$size],
            $plan['walls'],
            $sizes,
        );

        return $this->withPlan($plan);
    }

    /**
     * Draw ten rooms with a door each and spread 200 items over them, to test
     * how fast the editor is with a lot of furniture. Some of the items overlap.
     */
    public function furnished(): static
    {
        [$columns, $rows, $width, $depth] = [5, 2, 5000, 4500];
        $corners = $walls = $openings = $items = [];

        for ($row = 0; $row <= $rows; $row++) {
            for ($column = 0; $column <= $columns; $column++) {
                $corners[] = [$column * $width, $row * $depth];
                $index = $row * ($columns + 1) + $column;

                if ($column < $columns) {
                    $openings[] = ['wall' => count($walls), 'offset' => 4300, 'type' => 'door', 'width' => 800, 'height' => 2000, 'sill' => 0, 'hinge' => 'left', 'swing' => 'right'];
                    $walls[] = [$index, $index + 1];
                }

                if ($row < $rows) {
                    $walls[] = [$index, $index + $columns + 1];
                }
            }
        }

        $models = [['desk-simple', 900, 600, 750], ['wardrobe-two-door', 1000, 600, 2000], ['chair-wood', 450, 500, 850], ['box', 500, 500, 500]];

        for ($index = 0; $index < 200; $index++) {
            [$model, $itemWidth, $itemDepth, $height] = $models[$index % 4];
            $room = intdiv($index, 20);
            $place = $index % 20;

            $items[] = [
                'id' => (string) Str::uuid(),
                'libraryModelId' => $model,
                'x' => ($room % $columns) * $width + 700 + ($place % 5) * 900,
                'y' => intdiv($room, $columns) * $depth + 900 + intdiv($place, 5) * 900,
                'rotation' => $index * 15 % 360,
                'width' => $itemWidth,
                'depth' => $itemDepth,
                'height' => $height,
                'elevation' => 0,
                'mount' => 'floor',
            ];
        }

        return $this->withPlan(self::plan($corners, $walls, $openings))
            ->has(Variant::factory()->state(['items' => $items]));
    }

    /**
     * Build a valid plan from corners, as `[x, y]` in millimetres, and walls,
     * as the positions of their two corners in that list. An opening gives the
     * position of its wall as `wall`, and every other field as it is stored.
     *
     * @param  list<array{int, int}>  $corners
     * @param  list<array{int, int}>  $walls
     * @param  list<array<string, mixed>>  $openings
     * @return array{schema: int, vertices: list<array{id: string, x: int, y: int}>, walls: list<array{id: string, start: string, end: string, thickness: int, height: int}>, openings: list<mixed>}
     */
    public static function plan(array $corners, array $walls, array $openings = []): array
    {
        $vertices = array_map(
            fn (array $corner): array => ['id' => (string) Str::uuid(), 'x' => $corner[0], 'y' => $corner[1]],
            $corners,
        );

        $walls = array_map(fn (array $wall): array => [
            'id' => (string) Str::uuid(),
            'start' => $vertices[$wall[0]]['id'],
            'end' => $vertices[$wall[1]]['id'],
            'thickness' => Home::DEFAULT_SETTINGS['wallThickness'],
            'height' => Home::DEFAULT_SETTINGS['wallHeight'],
        ], $walls);

        return [
            'schema' => 1,
            'vertices' => $vertices,
            'walls' => $walls,
            'openings' => array_map(fn (array $opening): array => [
                'id' => (string) Str::uuid(),
                'wallId' => $walls[$opening['wall']]['id'],
                ...Arr::except($opening, 'wall'),
            ], $openings),
        ];
    }
}
