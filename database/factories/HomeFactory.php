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
