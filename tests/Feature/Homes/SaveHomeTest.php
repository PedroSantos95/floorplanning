<?php

namespace Tests\Feature\Homes;

use App\Homes\Limits;
use App\Homes\Paint;
use App\Homes\PlanDocument;
use App\Models\Home;
use App\Models\Product;
use App\Models\User;
use App\Models\Variant;
use Closure;
use Database\Factories\HomeFactory;
use Database\Seeders\LibrarySeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class SaveHomeTest extends TestCase
{
    use RefreshDatabase;

    private Home $home;

    private Variant $variant;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(LibrarySeeder::class);
        $user = User::factory()->create();
        $this->home = Home::factory()->for($user)->create();
        $this->variant = $this->home->variants()->sole();
        $this->actingAs($user);
    }

    public function test_a_save_stores_the_plan_and_answers_with_the_next_version(): void
    {
        $plan = $this->room();

        $this->savePlan($plan, 1)->assertOk()->assertExactJson(['version' => 2]);
        $this->assertStored($plan, 2);

        $plan['vertices'][0]['x'] = -250;

        $this->savePlan($plan, 2)->assertOk()->assertExactJson(['version' => 3]);
        $this->assertStored($plan, 3);
    }

    public function test_the_large_synthetic_home_is_a_valid_plan(): void
    {
        $plan = Home::factory()->large()->make()->plan;

        $this->assertCount(100, $plan['walls']);
        $this->assertCount(40, $plan['openings']);
        $this->savePlan($plan, 1)->assertOk();
    }

    public function test_the_furnished_synthetic_home_has_60_valid_items(): void
    {
        $home = Home::factory()->for($this->home->user)->furnishedRooms()->create();
        $items = $home->variants()->sole()->items;

        $this->assertCount(60, $items);
        $this->savePlan($home->plan, 1)->assertOk();
        $this->saveItems($items, 1)->assertOk();
    }

    public function test_a_save_from_an_older_version_answers_409_and_saves_nothing(): void
    {
        $first = $this->room();
        $this->savePlan($first, 1)->assertOk();

        $this->savePlan($this->room(), 1)->assertConflict()->assertJson(['version' => 2]);

        $this->assertStored($first, 2);
    }

    public function test_a_save_from_a_version_that_does_not_exist_yet_answers_409(): void
    {
        $this->savePlan($this->room(), 2)->assertConflict();

        $this->assertStored(PlanDocument::empty(), 1);
    }

    public function test_a_repeated_save_does_not_raise_the_version_again(): void
    {
        $plan = $this->room();

        $this->savePlan($plan, 1)->assertExactJson(['version' => 2]);
        // The answer was lost and the browser sends the same save again.
        $this->savePlan($plan, 1)->assertOk()->assertExactJson(['version' => 2]);
        // A save without a change.
        $this->savePlan($plan, 2)->assertOk()->assertExactJson(['version' => 2]);

        $this->savePlan(PlanDocument::empty(), 2)->assertOk()->assertExactJson(['version' => 3]);
    }

    public function test_the_order_of_keys_does_not_make_a_save_different(): void
    {
        $plan = $this->room();
        $this->savePlan($plan, 1)->assertOk();

        $plan['walls'] = array_map(array_reverse(...), $plan['walls']);

        $this->savePlan(array_reverse($plan), 1)->assertOk()->assertExactJson(['version' => 2]);
    }

    public function test_only_one_of_two_saves_that_arrive_together_is_stored(): void
    {
        $other = $this->room();
        // The other save is stored after this one has read the home and
        // before it writes.
        $this->beforeNextUpdateOf('homes', fn () => $this->storePlan($other, 2));

        $this->savePlan($this->room(), 1)->assertConflict()->assertJson(['version' => 2]);

        $this->assertStored($other, 2);
    }

    public function test_the_same_save_arriving_twice_together_is_stored_once(): void
    {
        $plan = $this->room();
        $this->beforeNextUpdateOf('homes', fn () => $this->storePlan($plan, 2));

        $this->savePlan($plan, 1)->assertOk()->assertExactJson(['version' => 2]);

        $this->assertStored($plan, 2);
    }

    public function test_a_home_deleted_during_a_save_answers_404(): void
    {
        $this->beforeNextUpdateOf('homes', fn () => DB::table('homes')->delete());

        $this->savePlan($this->room(), 1)->assertNotFound();
    }

    public function test_items_are_saved_apart_from_the_plan_with_their_own_version(): void
    {
        $items = [$this->item(['rotation' => 37.5])];

        $this->saveItems($items, 1)->assertOk()->assertExactJson(['version' => 2]);
        $this->saveItems($items, 1)->assertOk()->assertExactJson(['version' => 2]);
        $this->saveItems([$this->item()], 1)->assertConflict()->assertJson(['version' => 2]);

        $this->assertSame($items, $this->variant->fresh()->items);
        $this->assertStored(PlanDocument::empty(), 1);
        $this->savePlan($this->room(), 1)->assertOk();
    }

    public function test_saving_items_marks_the_home_as_changed(): void
    {
        $this->travel(1)->hours();

        $this->saveItems([$this->item()], 1)->assertOk();

        $this->assertTrue($this->home->fresh()->updated_at->gt($this->home->updated_at));
    }

    /**
     * @param  Closure(array<string, mixed>): array<string, mixed>  $change
     */
    #[DataProvider('invalidPlans')]
    public function test_a_plan_that_fails_the_check_answers_422_and_is_not_stored(string $error, Closure $change): void
    {
        $this->savePlan($change($this->room()), 1)->assertUnprocessable()->assertJsonValidationErrors($error);

        $this->assertStored(PlanDocument::empty(), 1);
    }

    /**
     * @return array<string, array{string, Closure}>
     */
    public static function invalidPlans(): array
    {
        $set = fn (string $path, mixed $value): array => [
            "plan.{$path}",
            function (array $plan) use ($path, $value): array {
                data_set($plan, $path, $value);

                return $plan;
            },
        ];

        return [
            'decimal coordinate' => $set('vertices.0.x', 10.5),
            'decimal thickness' => $set('walls.0.thickness', 100.5),
            'length as text' => $set('walls.0.height', '2500'),
            'missing length' => $set('walls.0.height', null),
            'wall too thick' => $set('walls.0.thickness', 1001),
            'wall without thickness' => $set('walls.0.thickness', 0),
            'coordinate out of range' => $set('vertices.0.y', 500001),
            'id that is not a UUID' => $set('vertices.0.id', 'corner'),
            'unknown schema' => $set('schema', 2),
            'corner that is not an object' => $set('vertices.0', 5),
            'list with keys' => $set('walls', ['first' => []]),
            'walls that are not a list' => $set('walls', null),
            'wall to a missing corner' => $set('walls.0.end', '7c9e6679-7425-40de-944b-e07fc1f90ae7'),
            'unknown key in the plan' => ['plan', fn (array $plan): array => [...$plan, 'extra' => 1]],
            'unknown key in a wall' => ['plan.walls.0', function (array $plan): array {
                $plan['walls'][0]['colour'] = 'red';

                return $plan;
            }],
            'wall from a corner to itself' => ['plan.walls.0.end', function (array $plan): array {
                $plan['walls'][0]['end'] = $plan['walls'][0]['start'];

                return $plan;
            }],
            'repeated id' => ['plan.vertices.1.id', function (array $plan): array {
                $plan['vertices'][1]['id'] = $plan['vertices'][0]['id'];

                return $plan;
            }],
            'missing list' => ['plan.vertices', function (array $plan): array {
                unset($plan['vertices']);

                return $plan;
            }],
            'too many walls' => ['plan.walls', function (array $plan): array {
                $plan['walls'] = array_fill(0, Limits::count('walls') + 1, $plan['walls'][0]);

                return $plan;
            }],
        ];
    }

    public function test_doors_and_windows_are_stored_with_the_plan(): void
    {
        // The first wall is 4200 mm long and 2500 mm high. All three touch.
        $plan = $this->room();
        $plan['openings'] = [
            $this->opening($plan, ['offset' => 400, 'hinge' => 'left', 'swing' => 'right']),
            $this->opening($plan, ['type' => 'window', 'offset' => 1400, 'width' => 1200, 'height' => 1600, 'sill' => 900]),
            $this->opening($plan, ['type' => 'window', 'offset' => 3100, 'width' => 2200, 'height' => 2500]),
        ];

        $this->savePlan($plan, 1)->assertOk();

        $this->assertStored($plan, 2);
    }

    /**
     * @param  array<string, mixed>  ...$openings
     */
    #[DataProvider('invalidOpenings')]
    public function test_a_door_or_window_that_fails_the_check_answers_422_and_is_not_stored(string $error, array ...$openings): void
    {
        $plan = $this->room();
        $plan['openings'] = array_map(fn (array $change): array => $this->opening($plan, $change), $openings);

        $this->savePlan($plan, 1)->assertUnprocessable()->assertJsonValidationErrors("plan.openings.{$error}");

        $this->assertStored(PlanDocument::empty(), 1);
    }

    /**
     * @return array<string, list<mixed>>
     */
    public static function invalidOpenings(): array
    {
        $door = ['hinge' => 'left', 'swing' => 'left'];
        $window = ['type' => 'window'];

        return [
            'missing wall' => ['0.wallId', [...$door, 'wallId' => '7c9e6679-7425-40de-944b-e07fc1f90ae7']],
            'wall that is not an id' => ['0.wallId', [...$door, 'wallId' => 'wall']],
            'before the start of the wall' => ['0.offset', [...$door, 'offset' => 399]],
            'past the end of the wall' => ['0.offset', [...$door, 'offset' => 3801]],
            'negative offset' => ['0.offset', [...$door, 'offset' => -1]],
            'decimal offset' => ['0.offset', [...$door, 'offset' => 1000.5]],
            'overlap' => ['1.offset', [...$window, 'offset' => 1000], [...$window, 'offset' => 1799]],
            'overlap in another order' => ['0.offset', [...$window, 'offset' => 1799], [...$window, 'offset' => 1000]],
            'higher than the wall' => ['0.height', [...$door, 'height' => 2501]],
            'higher than the wall from its sill' => ['0.height', [...$window, 'height' => 1601, 'sill' => 900]],
            'too narrow' => ['0.width', [...$door, 'width' => 99]],
            'below the floor' => ['0.sill', [...$window, 'sill' => -1]],
            'unknown type' => ['0.type', [...$door, 'type' => 'arch']],
            'unknown hinge' => ['0.hinge', [...$door, 'hinge' => 'top']],
            'door without a hinge' => ['0.type', ['swing' => 'left']],
            'door without a swing' => ['0.type', ['hinge' => 'left']],
            'door above the floor' => ['0.type', [...$door, 'sill' => 100]],
            'window with a hinge' => ['0.type', [...$window, 'hinge' => 'left']],
            'unknown key' => ['0', [...$window, 'colour' => 'red']],
            'repeated id' => [
                '1.id',
                [...$window, 'id' => '7c9e6679-7425-40de-944b-e07fc1f90ae7'],
                [...$window, 'id' => '7c9e6679-7425-40de-944b-e07fc1f90ae7', 'offset' => 3000],
            ],
        ];
    }

    public function test_room_names_are_stored_with_the_plan(): void
    {
        $plan = $this->room();
        $plan['rooms'] = [$this->roomDetails(), $this->roomDetails(['name' => str_repeat('é', Limits::count('roomName'))])];

        $this->savePlan($plan, 1)->assertOk();
        $this->assertStored($plan, 2);

        // A plan from before rooms had names can still be saved.
        unset($plan['rooms']);

        $this->savePlan($plan, 2)->assertOk();
        $this->assertStored($plan, 3);
    }

    /**
     * @param  array<string, mixed>  ...$rooms
     */
    #[DataProvider('invalidRooms')]
    public function test_a_room_name_that_fails_the_check_answers_422_and_is_not_stored(string $error, array ...$rooms): void
    {
        $plan = $this->room();
        $plan['rooms'] = array_map(fn (array $change): array => $this->roomDetails($change), $rooms);

        $this->savePlan($plan, 1)->assertUnprocessable()->assertJsonValidationErrors("plan.rooms.{$error}");

        $this->assertStored(PlanDocument::empty(), 1);
    }

    /**
     * @return array<string, list<mixed>>
     */
    public static function invalidRooms(): array
    {
        $id = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

        return [
            'empty name' => ['0.name', ['name' => ' ']],
            'name that is not text' => ['0.name', ['name' => 5]],
            'name that is too long' => ['0.name', ['name' => str_repeat('a', 61)]],
            'decimal place' => ['0.x', ['x' => 1.5]],
            'place outside the plan' => ['0.y', ['y' => 500001]],
            'id that is not an id' => ['0.id', ['id' => 'kitchen']],
            'unknown key' => ['0', ['area' => 12]],
            'repeated id' => ['1.id', ['id' => $id], ['id' => $id]],
            'floor that is not there' => ['0.floorMaterial', ['floorMaterial' => 'lava']],
            'floor that is not text' => ['0.floorMaterial', ['floorMaterial' => ['carpet']]],
            'empty floor' => ['0.floorMaterial', ['floorMaterial' => '']],
            'colour with a name' => ['0.wallColour', ['wallColour' => 'blue']],
            'colour that is more' => ['0.wallColour', ['wallColour' => "#ffffff;\n"]],
            'colour in capitals' => ['0.wallColour', ['wallColour' => '#FFFFFF']],
            'empty colour' => ['0.floorColour', ['floorColour' => '']],
            'no colour' => ['0.floorColour', ['floorColour' => null]],
            'direction between two quarters' => ['0.floorRotation', ['floorRotation' => 45]],
            'whole turn' => ['0.floorRotation', ['floorRotation' => 360]],
            'direction as text' => ['0.floorRotation', ['floorRotation' => '90']],
        ];
    }

    public function test_paint_is_stored_with_the_plan(): void
    {
        $plan = $this->room();
        $plan['walls'][0]['leftColour'] = '#4f7396';
        $plan['walls'][1] = [...$plan['walls'][1], 'leftColour' => '#ffffff', 'rightColour' => '#c98a6b'];
        $plan['rooms'] = [
            $this->roomDetails(['wallColour' => '#4f7396', 'floorMaterial' => 'oak-parquet', 'floorColour' => '#cbb89c', 'floorRotation' => 270]),
            // Without a name, and a floor that is not turned.
            Arr::except($this->roomDetails(['floorMaterial' => 'plain', 'floorRotation' => 0]), 'name'),
        ];

        $this->savePlan($plan, 1)->assertOk();
        $this->assertStored($plan, 2);
        $this->get(route('homes.show', $this->home))->assertInertia(
            fn (AssertableInertia $page) => $page->where('home.plan.rooms', $plan['rooms'])->where('home.plan.walls', $plan['walls']),
        );
    }

    public function test_every_floor_of_the_editor_can_be_stored(): void
    {
        $plan = $this->room();
        $plan['rooms'] = array_map(fn (string $id): array => $this->roomDetails(['floorMaterial' => $id]), Paint::floors());

        $this->assertGreaterThanOrEqual(8, count($plan['rooms']));
        $this->savePlan($plan, 1)->assertOk();
        $this->assertStored($plan, 2);
    }

    #[DataProvider('invalidFaces')]
    public function test_a_wall_colour_that_fails_the_check_answers_422_and_is_not_stored(string $side, mixed $colour): void
    {
        $plan = $this->room();
        $plan['walls'][0][$side] = $colour;

        $this->savePlan($plan, 1)->assertUnprocessable()->assertJsonValidationErrors("plan.walls.0.{$side}");
        $this->assertStored(PlanDocument::empty(), 1);
    }

    /**
     * @return array<string, array{string, mixed}>
     */
    public static function invalidFaces(): array
    {
        return [
            'a name' => ['leftColour', 'red'],
            'three digits' => ['rightColour', '#fff'],
            'nothing' => ['leftColour', null],
            'empty' => ['rightColour', ''],
            'a number' => ['leftColour', 255],
            'a style' => ['leftColour', '#ffffff;background:url(//example.com)'],
        ];
    }

    public function test_another_user_can_neither_read_nor_change_the_paint(): void
    {
        $plan = $this->room();
        $plan['rooms'] = [$this->roomDetails(['wallColour' => '#4f7396'])];
        $this->savePlan($plan, 1)->assertOk();

        $this->actingAs(User::factory()->create());
        $this->get(route('homes.show', $this->home))->assertNotFound();
        $this->savePlan([...$plan, 'rooms' => [$this->roomDetails(['wallColour' => '#ffffff'])]], 2)->assertNotFound();

        $this->assertStored($plan, 2);
    }

    public function test_measurements_are_stored_with_the_plan(): void
    {
        $plan = $this->room();
        $before = $plan;
        $plan['measurements'] = [$this->measurement(), $this->measurement(['end' => ['x' => 50, 'y' => 51]])];

        $this->savePlan($plan, 1)->assertOk();
        $this->assertStored($plan, 2);
        $this->get(route('homes.show', $this->home))->assertInertia(
            fn (AssertableInertia $page) => $page->where('home.plan.measurements', $plan['measurements']),
        );

        // A plan from before there were measurements, or after clearing them.
        $this->savePlan($before, 2)->assertOk();
        $this->assertStored($before, 3);
    }

    public function test_another_user_can_neither_read_nor_change_the_measurements(): void
    {
        $plan = $this->room();
        $plan['measurements'] = [$this->measurement()];
        $this->savePlan($plan, 1)->assertOk();

        $this->actingAs(User::factory()->create());

        $this->get(route('homes.show', $this->home))->assertNotFound();
        $this->savePlan([...$plan, 'measurements' => []], 2)->assertNotFound();
        $this->assertStored($plan, 2);
    }

    /**
     * @param  array<string, mixed>  ...$measurements
     */
    #[DataProvider('invalidMeasurements')]
    public function test_a_measurement_that_fails_the_check_answers_422_and_is_not_stored(string $error, array ...$measurements): void
    {
        $plan = $this->room();
        $plan['measurements'] = array_map(fn (array $change): array => $this->measurement($change), $measurements);

        $this->savePlan($plan, 1)->assertUnprocessable()->assertJsonValidationErrors("plan.measurements.{$error}");
        $this->assertStored(PlanDocument::empty(), 1);
    }

    /**
     * @return array<string, array<mixed>>
     */
    public static function invalidMeasurements(): array
    {
        $id = (string) Str::uuid();

        return [
            'no id' => ['0.id', ['id' => null]],
            'an id that is not a UUID' => ['0.id', ['id' => 'one']],
            'a repeated id' => ['1.id', ['id' => $id], ['id' => $id]],
            'no start' => ['0.start', ['start' => null]],
            'an end that is not a point' => ['0.end', ['end' => 'here']],
            'half a point' => ['0.end.y', ['end' => ['x' => 1]]],
            'a fraction of a millimetre' => ['0.start.x', ['start' => ['x' => 0.5, 'y' => 0]]],
            'a number as text' => ['0.start.y', ['start' => ['x' => 0, 'y' => '7']]],
            'outside the plan' => ['0.end.x', ['end' => ['x' => 500001, 'y' => 0]]],
            'two equal points' => ['0.end', ['end' => ['x' => 50, 'y' => 50]]],
            'an unknown key' => ['0', ['wallId' => $id]],
            'an unknown key in a point' => ['0.end', ['end' => ['x' => 1, 'y' => 1, 'z' => 1]]],
        ];
    }

    public function test_too_many_measurements_answer_422(): void
    {
        $plan = $this->room();
        $plan['measurements'] = array_map(fn (): array => $this->measurement(), range(0, Limits::count('measurements')));

        $this->savePlan($plan, 1)->assertUnprocessable()->assertJsonValidationErrors('plan.measurements');
        $this->savePlan([...$plan, 'measurements' => ['a' => $this->measurement()]], 1)
            ->assertUnprocessable()->assertJsonValidationErrors('plan.measurements');
    }

    public function test_the_sun_is_stored_with_the_plan(): void
    {
        $sun = ['northDeg' => 359, 'latitude' => -33.8688, 'longitude' => 151.2093, 'date' => '2028-02-29', 'timeMinutes' => 1439];
        $plan = [...$this->room(), 'sun' => $sun];

        $this->savePlan($plan, 1)->assertOk();
        $this->assertStored($plan, 2);

        // Only what the user has set is there.
        $plan['sun'] = ['northDeg' => 0];

        $this->savePlan($plan, 2)->assertOk();
        $this->assertStored($plan, 3);

        // A plan from before there was a sun can still be saved.
        unset($plan['sun']);

        $this->savePlan($plan, 3)->assertOk();
        $this->assertStored($plan, 4);
    }

    public function test_the_sun_of_another_users_home_cannot_be_changed(): void
    {
        $this->actingAs(User::factory()->create());

        $this->savePlan([...$this->room(), 'sun' => ['northDeg' => 90]], 1)->assertNotFound();

        $this->assertStored(PlanDocument::empty(), 1);
    }

    #[DataProvider('invalidSuns')]
    public function test_a_sun_that_fails_the_check_answers_422_and_is_not_stored(string $error, mixed $sun): void
    {
        $this->savePlan([...$this->room(), 'sun' => $sun], 1)
            ->assertUnprocessable()
            ->assertJsonValidationErrors("plan.sun{$error}");

        $this->assertStored(PlanDocument::empty(), 1);
    }

    /**
     * @return array<string, array{string, mixed}>
     */
    public static function invalidSuns(): array
    {
        return [
            'nothing' => ['', null],
            'empty' => ['', []],
            'text' => ['', 'noon'],
            'unknown key' => ['', ['northDeg' => 1, 'weather' => 'rain']],
            'full turn' => ['.northDeg', ['northDeg' => 360]],
            'negative turn' => ['.northDeg', ['northDeg' => -1]],
            'decimal turn' => ['.northDeg', ['northDeg' => 1.5]],
            'latitude past the pole' => ['.latitude', ['latitude' => 90.1, 'longitude' => 0]],
            'latitude as text' => ['.latitude', ['latitude' => '38', 'longitude' => 0]],
            'longitude out of range' => ['.longitude', ['latitude' => 0, 'longitude' => -180.5]],
            'latitude alone' => ['.longitude', ['latitude' => 38]],
            'longitude alone' => ['.latitude', ['longitude' => 0]],
            'day that does not exist' => ['.date', ['date' => '2026-02-29']],
            'date in another form' => ['.date', ['date' => '21/06/2026']],
            'date with a time' => ['.date', ['date' => '2026-06-21T12:00']],
            'date too long ago' => ['.date', ['date' => '1899-12-31']],
            'date too far away' => ['.date', ['date' => '2101-01-01']],
            'time after midnight' => ['.timeMinutes', ['timeMinutes' => 1440]],
            'time as text' => ['.timeMinutes', ['timeMinutes' => '12:00']],
        ];
    }

    public function test_openings_on_a_wall_that_is_refused_do_not_break_the_check(): void
    {
        $plan = $this->room();
        $plan['openings'] = [$this->opening($plan, ['type' => 'window'])];
        $plan['walls'][0]['end'] = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

        $this->savePlan($plan, 1)->assertJsonValidationErrors('plan.walls.0.end');

        $plan = $this->room();
        $plan['openings'] = array_fill(0, Limits::count('openings') + 1, $this->opening($plan, ['type' => 'window']));

        $this->savePlan($plan, 1)->assertJsonValidationErrors('plan.openings');
    }

    /**
     * @param  array<string, mixed>  $change
     */
    #[DataProvider('invalidItems')]
    public function test_an_item_that_fails_the_check_answers_422_and_is_not_stored(string $error, array $change): void
    {
        $this->saveItems([$this->item($change)], 1)->assertUnprocessable()->assertJsonValidationErrors("items.0{$error}");

        $this->assertSame([], $this->variant->fresh()->items);
        $this->assertSame(1, $this->variant->fresh()->items_version);
    }

    /**
     * @return array<string, array{string, array<string, mixed>}>
     */
    public static function invalidItems(): array
    {
        return [
            'decimal width' => ['.width', ['width' => 800.5]],
            'no depth' => ['.depth', ['depth' => 0]],
            'full turn' => ['.rotation', ['rotation' => 360]],
            'rotation as text' => ['.rotation', ['rotation' => '90']],
            'below the floor' => ['.elevation', ['elevation' => -1]],
            'unknown key' => ['', ['script' => 'alert(1)']],
            'unknown model' => ['.libraryModelId', ['libraryModelId' => 'sofa-that-does-not-exist']],
            'no model' => ['.libraryModelId', ['libraryModelId' => null]],
            'model that is not text' => ['.libraryModelId', ['libraryModelId' => ['box']]],
            'model id that is too long' => ['.libraryModelId', ['libraryModelId' => str_repeat('a', 101)]],
            'on a wall' => ['.mount', ['mount' => 'wall']],
            'place outside the plan' => ['.x', ['x' => 500001]],
            'decimal place' => ['.y', ['y' => 0.5]],
            'too high above the floor' => ['.elevation', ['elevation' => 10001]],
            'too wide' => ['.width', ['width' => 20001]],
            'negative rotation' => ['.rotation', ['rotation' => -15]],
            'product id as text' => ['.productId', ['productId' => '1']],
            'product id of nothing' => ['.productId', ['productId' => 0]],
            'no product id' => ['.productId', ['productId' => null]],
            'colour by name' => ['.colour', ['colour' => 'blue']],
            'colour that is not text' => ['.colour', ['colour' => ['#1f4e8c']]],
            'light that is a number' => ['.lightOn', ['lightOn' => 1]],
            'light without a value' => ['.lightOn', ['lightOn' => null]],
            'light too weak' => ['.lightStrength', ['lightStrength' => 9]],
            'light too strong' => ['.lightStrength', ['lightStrength' => 201]],
            'half a percent' => ['.lightStrength', ['lightStrength' => 50.5]],
            'strength as text' => ['.lightStrength', ['lightStrength' => '50']],
            'light of another colour' => ['.lightColour', ['lightColour' => 'red']],
            'light without a colour' => ['.lightColour', ['lightColour' => '']],
            'light with several colours' => ['.lightColour', ['lightColour' => ['warm']]],
        ];
    }

    public function test_the_light_of_a_lamp_is_saved_with_it(): void
    {
        $lamp = ['libraryModelId' => 'table-lamp-shade', 'width' => 300, 'depth' => 300, 'height' => 480];
        $items = [
            $this->item([...$lamp, 'lightOn' => false, 'lightStrength' => 10, 'lightColour' => 'cool']),
            $this->item([...$lamp, 'lightStrength' => 200, 'lightColour' => 'neutral']),
            // One that was placed before lamps gave light.
            $this->item($lamp),
        ];

        $this->saveItems($items, 1)->assertOk();

        $this->assertEquals($items, $this->variant->fresh()->items);
    }

    /**
     * The same cases as in tests/js/itemSize.test.mjs.
     *
     * @param  array<string, int>  $size
     * @param  list<string>  $outside
     * @param  array<string, int>  $held
     */
    #[DataProvider('itemSizes')]
    public function test_a_size_outside_the_limits_of_its_model_answers_422(string $model, array $size, array $outside, array $held): void
    {
        $answer = $this->saveItems([$this->item(['libraryModelId' => $model, ...$size])], 1);

        if ($outside === []) {
            $answer->assertOk();
        } else {
            $answer->assertUnprocessable()->assertJsonCount(count($outside), 'errors')
                ->assertJsonValidationErrors(array_map(fn (string $axis): string => "items.0.{$axis}", $outside));
            $this->assertSame([], $this->variant->fresh()->items);
        }

        // What the editor makes of it is always accepted.
        $this->saveItems([$this->item(['libraryModelId' => $model, ...$held])], $this->variant->fresh()->items_version)->assertOk();
    }

    /**
     * @return array<string, array{string, array<string, int>, list<string>, array<string, int>}>
     */
    public static function itemSizes(): array
    {
        $cases = json_decode((string) file_get_contents(__DIR__.'/../../fixtures/item-sizes.json'), true, flags: JSON_THROW_ON_ERROR);

        return array_map(fn (array $case): array => [$case['model'], $case['size'], $case['outside'], $case['held']], $cases);
    }

    public function test_the_limits_of_a_size_are_named(): void
    {
        $this->saveItems([
            $this->item(),
            $this->item(['libraryModelId' => 'sofa-two-seat', 'width' => 2001, 'depth' => 900, 'height' => 820]),
        ], 1)->assertJsonCount(1, 'errors')->assertJsonPath('errors', [
            'items.1.width' => ['This size has to be between 1300 and 2000 mm for its model.'],
        ]);
    }

    public function test_a_home_with_a_size_from_before_its_limits_still_opens(): void
    {
        $items = [$this->item(['width' => 9000])];
        $this->variant->forceFill(['items' => $items])->save();

        // The editor corrects it, see heldItems() in itemSize.ts.
        $this->get(route('homes.show', $this->home))->assertOk()
            ->assertInertia(fn (AssertableInertia $page) => $page->where('variants.0.items', $items));
        $this->saveItems([[...$items[0], 'width' => 2200]], 1)->assertOk();
    }

    public function test_every_item_with_an_unknown_model_is_named(): void
    {
        $this->saveItems([
            $this->item(),
            $this->item(['libraryModelId' => 'gone']),
            $this->item(['libraryModelId' => 'box']),
            $this->item(['libraryModelId' => 'gone']),
        ], 1)->assertUnprocessable()->assertJsonCount(2, 'errors')->assertJsonValidationErrors([
            'items.1.libraryModelId' => __('homes.invalid_library_model'),
            'items.3.libraryModelId' => __('homes.invalid_library_model'),
        ]);

        $this->assertSame([], $this->variant->fresh()->items);
    }

    public function test_items_at_their_limit_fit_in_one_save_and_ask_for_models_once(): void
    {
        $product = Product::factory()->for($this->home->user)->create();
        $items = array_map(fn (int $i): array => $this->item([
            'productId' => $product->id,
            'colour' => '#1f4e8c',
            'lightOn' => false,
            'lightStrength' => 100,
            'lightColour' => 'neutral',
            'x' => -400000 - $i,
            'rotation' => 359.9,
            ...$i % 2 === 0 ? [] : [
                'libraryModelId' => 'ceiling-lamp-bar',
                'mount' => 'ceiling',
                'width' => 1000,
                'depth' => 180,
                'height' => 850,
            ],
        ]), range(1, Limits::count('items')));
        DB::enableQueryLog();

        $this->saveItems($items, 1)->assertOk();

        $this->assertCount(1, array_filter(
            DB::getQueryLog(),
            fn (array $entry): bool => str_contains($entry['query'], 'library_models'),
        ));
        $this->assertEquals($items, $this->variant->fresh()->items);
    }

    public function test_another_user_can_neither_read_nor_change_the_items(): void
    {
        $items = [$this->item()];
        $this->saveItems($items, 1)->assertOk();

        $other = User::factory()->create();
        $own = Home::factory()->for($other)->create();
        $this->actingAs($other);

        $this->get(route('homes.show', $this->home))->assertNotFound();
        $this->saveItems([], 2)->assertNotFound();
        // Neither through a home of their own.
        $this->putJson(
            route('homes.variants.items.save', [$own, $this->variant]),
            ['version' => 2, 'items' => []],
        )->assertNotFound();

        $this->assertSame($items, $this->variant->fresh()->items);
        $this->assertSame(2, $this->variant->fresh()->items_version);
    }

    public function test_an_item_can_stand_for_a_product_of_the_owner_only(): void
    {
        $own = Product::factory()->for($this->home->user)->create();
        $foreign = Product::factory()->create();
        $item = $this->item(['productId' => $own->id, 'colour' => '#1f4e8c']);

        $this->saveItems([$item], 1)->assertOk();
        $this->assertEquals([$item], $this->variant->fresh()->items);

        // A product of another user looks the same as one that does not exist.
        foreach ([$foreign->id, $foreign->id + 100] as $id) {
            $this->saveItems([$item, $this->item(['productId' => $id])], 2)
                ->assertUnprocessable()
                ->assertJsonPath('errors', ['items.1.productId' => [__('homes.invalid_product')]]);
        }

        $foreign->delete();
        $this->saveItems([$this->item(['productId' => $foreign->id])], 2)->assertJsonValidationErrors('items.0.productId');
        $this->assertEquals([$item], $this->variant->fresh()->items);

        // The other user cannot use this one in a home of their own either.
        $home = Home::factory()->for($foreign->user)->create();
        $this->actingAs($foreign->user)
            ->putJson(route('homes.variants.items.save', [$home, $home->variants()->sole()]), ['version' => 1, 'items' => [$item]])
            ->assertJsonValidationErrors('items.0.productId');
        $this->assertSame([], $home->variants()->sole()->items);
    }

    public function test_an_item_stays_as_it_is_when_its_product_is_deleted(): void
    {
        $product = Product::factory()->for($this->home->user)->create();
        $item = $this->item(['libraryModelId' => 'box', 'productId' => $product->id, 'colour' => '#1f4e8c', 'width' => 6000, 'depth' => 700, 'height' => 3100]);
        $second = $this->home->variants()->create(['name' => 'Second']);
        $saveSecond = fn (array $items, int $version): TestResponse => $this->putJson(
            route('homes.variants.items.save', [$this->home, $second]),
            ['version' => $version, 'items' => $items],
        );
        $this->saveItems([$item], 1)->assertOk();
        $saveSecond([$item], 1)->assertOk();

        $this->deleteJson(route('products.destroy', $product))->assertNoContent();

        $this->get(route('homes.show', $this->home))->assertOk()->assertInertia(
            fn (AssertableInertia $page) => $page
                ->has('products', 0)
                ->where('variants.0.items.0', $item)
                ->where('variants.1.items.0', $item),
        );
        // In every variant it can be changed, removed and brought back by undo.
        $this->saveItems([[...$item, 'x' => 900]], 2)->assertOk();
        $this->saveItems([], 3)->assertOk();
        $this->saveItems([$item], 4)->assertOk();
        $saveSecond([[...$item, 'x' => 900]], 2)->assertOk();
    }

    public function test_the_editor_gets_the_products_of_the_owner_only(): void
    {
        Product::factory()->create(['name' => 'Of someone else']);
        $first = Product::factory()->for($this->home->user)->create(['ai_category' => 'sofa']);
        $second = Product::factory()->for($this->home->user)->create();

        $this->get(route('homes.show', $this->home))->assertInertia(
            fn (AssertableInertia $page) => $page
                ->has('products', 2)
                ->where('products.0.id', $second->id)
                ->where('products.0.aiCategory', null)
                ->where('products.1.id', $first->id)
                ->where('products.1.aiCategory', 'sofa')
                ->where('products.1.price', 49900),
        );
    }

    public function test_too_many_items_or_repeated_ids_answer_422(): void
    {
        $item = $this->item();

        $this->saveItems(array_fill(0, Limits::count('items') + 1, $item), 1)->assertJsonValidationErrors('items');
        $this->saveItems([$item, $item], 1)->assertJsonValidationErrors('items.1.id');
    }

    public function test_a_save_above_the_size_limit_answers_422(): void
    {
        $plan = [...$this->room(), 'extra' => str_repeat('a', Limits::count('documentBytes'))];

        $this->savePlan($plan, 1)
            ->assertUnprocessable()
            ->assertJsonPath('errors.plan.0', __('homes.invalid_size'));

        $this->assertStored(PlanDocument::empty(), 1);
    }

    public function test_a_save_needs_a_whole_version_number(): void
    {
        foreach ([null, 0, '1', 1.5] as $version) {
            $this->putJson(route('homes.plan.save', $this->home), ['version' => $version, 'plan' => $this->room()])
                ->assertUnprocessable()
                ->assertJsonValidationErrors('version');
        }
    }

    public function test_a_plan_at_its_limits_fits_in_one_save(): void
    {
        $walls = Limits::count('walls');
        $corners = array_map(fn (int $i): array => [$i * 200, -$i], range(1, Limits::count('vertices')));
        $plan = HomeFactory::plan($corners, array_map(fn (int $i): array => [$i, $i + 1], range(0, $walls - 1)));
        $plan['openings'] = array_map(fn (int $i): array => $this->opening($plan, [
            'wallId' => $plan['walls'][$i % $walls]['id'],
            'offset' => 100,
            'width' => 200,
            'hinge' => 'right',
            'swing' => 'right',
        ]), range(0, Limits::count('openings') - 1));
        $plan['rooms'] = array_map(
            fn (int $i): array => $this->roomDetails(['x' => $i, 'name' => str_repeat('é', Limits::count('roomName'))]),
            range(1, Limits::count('rooms')),
        );
        $plan['measurements'] = array_map(fn (): array => $this->measurement(), range(1, Limits::count('measurements')));

        $this->savePlan($plan, 1)->assertOk();
    }

    /**
     * @return array<string, mixed>
     */
    private function room(): array
    {
        return HomeFactory::plan([[0, 0], [4200, 0], [4200, 3500]], [[0, 1], [1, 2], [2, 0]]);
    }

    /**
     * @param  array<string, mixed>  $change
     * @return array<string, mixed>
     */
    private function measurement(array $change = []): array
    {
        return [
            'id' => (string) Str::uuid(),
            'start' => ['x' => 50, 'y' => 50],
            'end' => ['x' => 4150, 'y' => 50],
            ...$change,
        ];
    }

    /**
     * @param  array<string, mixed>  $change
     * @return array<string, mixed>
     */
    private function roomDetails(array $change = []): array
    {
        return ['id' => (string) Str::uuid(), 'x' => 3000, 'y' => 1000, 'name' => 'Kitchen', ...$change];
    }

    /**
     * A door on the first wall, without a hinge and a swing.
     *
     * @param  array<string, mixed>  $plan
     * @param  array<string, mixed>  $change
     * @return array<string, mixed>
     */
    private function opening(array $plan, array $change = []): array
    {
        return [
            'id' => (string) Str::uuid(),
            'wallId' => $plan['walls'][0]['id'],
            'type' => 'door',
            'offset' => 1000,
            'width' => 800,
            'height' => 1200,
            'sill' => 0,
            ...$change,
        ];
    }

    /**
     * @param  array<string, mixed>  $change
     * @return array<string, mixed>
     */
    private function item(array $change = []): array
    {
        return [
            'id' => (string) Str::uuid(),
            'libraryModelId' => 'dining-table-rectangular',
            'x' => 1200,
            'y' => 900,
            'rotation' => 90,
            'width' => 1600,
            'depth' => 800,
            'height' => 750,
            'elevation' => 0,
            'mount' => 'floor',
            ...$change,
        ];
    }

    /**
     * @param  array<string, mixed>  $plan
     */
    private function savePlan(array $plan, int $version): TestResponse
    {
        return $this->putJson(route('homes.plan.save', $this->home), ['version' => $version, 'plan' => $plan]);
    }

    /**
     * @param  list<array<string, mixed>>  $items
     */
    private function saveItems(array $items, int $version): TestResponse
    {
        return $this->putJson(
            route('homes.variants.items.save', [$this->home, $this->variant]),
            ['version' => $version, 'items' => $items],
        );
    }

    /**
     * @param  array<string, mixed>  $plan
     */
    private function assertStored(array $plan, int $version): void
    {
        $stored = $this->home->fresh();

        $this->assertSame($plan, $stored->plan);
        $this->assertSame($version, $stored->plan_version);
    }

    /**
     * @param  array<string, mixed>  $plan
     */
    private function storePlan(array $plan, int $version): void
    {
        DB::table('homes')->update(['plan' => json_encode($plan), 'plan_version' => $version]);
    }

    /**
     * Run something once, just before the next UPDATE of a table is sent.
     */
    private function beforeNextUpdateOf(string $table, Closure $callback): void
    {
        $done = false;

        DB::connection()->beforeExecuting(function (string $query) use ($table, $callback, &$done): void {
            if (! $done && str_starts_with($query, "update \"{$table}\"")) {
                $done = true;
                $callback();
            }
        });
    }
}
