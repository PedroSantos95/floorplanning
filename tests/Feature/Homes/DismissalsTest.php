<?php

namespace Tests\Feature\Homes;

use App\Homes\DismissalsDocument;
use App\Homes\Limits;
use App\Models\Home;
use App\Models\User;
use App\Models\Variant;
use Database\Seeders\LibrarySeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class DismissalsTest extends TestCase
{
    use RefreshDatabase;

    private Home $home;

    private Variant $variant;

    protected function setUp(): void
    {
        parent::setUp();

        $user = User::factory()->create();
        $this->home = Home::factory()->for($user)->create();
        $this->variant = $this->home->variants()->sole();
        $this->actingAs($user);
    }

    public function test_dismissed_warnings_are_saved_with_the_variant_and_shown_again(): void
    {
        $dismissals = [$this->dismissal(), $this->dismissal(['kind' => 'item_overlaps_wall'])];

        $this->saveDismissals($dismissals, 1)->assertOk()->assertExactJson(['version' => 2]);
        $this->saveDismissals($dismissals, 1)->assertOk()->assertExactJson(['version' => 2]);

        $this->get(route('homes.show', $this->home))->assertInertia(
            fn (AssertableInertia $page) => $page
                ->where('variants.0.dismissals', $dismissals)
                ->where('variants.0.dismissalsVersion', 2)
                ->where('variants.0.itemsVersion', 1),
        );

        $this->saveDismissals([], 2)->assertOk()->assertExactJson(['version' => 3]);
        $this->assertSame([], $this->variant->fresh()->dismissals);
    }

    public function test_a_dismissed_walkway_is_saved_with_its_state_and_without_items(): void
    {
        $dismissals = array_map(fn (string $kind): array => $this->dismissal([
            'kind' => $kind,
            'places' => [],
            'state' => '1k9x2m7q3zp',
        ]), DismissalsDocument::KINDS);

        $this->saveDismissals($dismissals, 1)->assertOk();
        $this->assertSame($dismissals, $this->variant->fresh()->dismissals);
    }

    public function test_a_save_from_an_older_version_is_refused(): void
    {
        $first = [$this->dismissal()];

        $this->saveDismissals($first, 1)->assertOk();
        $this->saveDismissals([$this->dismissal()], 1)->assertConflict()->assertJson(['version' => 2]);
        $this->assertSame($first, $this->variant->fresh()->dismissals);
    }

    public function test_a_variant_from_before_dismissals_opens_and_can_be_saved(): void
    {
        $id = DB::table('variants')->insertGetId([
            'home_id' => $this->home->id,
            'name' => 'Old',
            'items' => '[]',
            'items_version' => 4,
        ]);
        $this->variant->delete();
        $this->variant = Variant::query()->findOrFail($id);

        $this->get(route('homes.show', $this->home))->assertInertia(
            fn (AssertableInertia $page) => $page
                ->where('variants.0.dismissals', [])
                ->where('variants.0.dismissalsVersion', 1),
        );
        $this->saveDismissals([$this->dismissal()], 1)->assertOk();
    }

    /**
     * @param  array<string, mixed>  $change
     */
    #[DataProvider('refusedDismissals')]
    public function test_a_dismissal_with_a_wrong_field_is_refused(array $change, string $error): void
    {
        $this->saveDismissals([$this->dismissal($change)], 1)
            ->assertUnprocessable()
            ->assertJsonValidationErrors("dismissals.0{$error}");

        $this->assertSame([], $this->variant->fresh()->dismissals);
    }

    /**
     * @return array<string, array{array<string, mixed>, string}>
     */
    public static function refusedDismissals(): array
    {
        return [
            'an unknown kind' => [['kind' => 'something'], '.kind'],
            'an unknown key' => [['sentence' => 'Sofa overlaps Table'], ''],
            'no ids' => [['ids' => []], '.ids'],
            'ids that are not a list' => [['ids' => ['a' => 'b']], '.ids'],
            'an id that is not a UUID' => [['ids' => ['table'], 'places' => []], '.ids.0'],
            'an id that is not text' => [['ids' => [['x']], 'places' => []], '.ids.0'],
            'too many ids' => [['ids' => array_fill(0, 101, 'a')], '.ids'],
            'a state that is not text' => [['state' => 12], '.state'],
            'a state that is empty' => [['state' => ''], '.state'],
            'a state that is too long' => [['state' => str_repeat('a', 17)], '.state'],
            'a state with other characters' => [['state' => 'a b'], '.state'],
            'places that are missing' => [['places' => null], '.places'],
            'a place that is not an object' => [['places' => ['x']], '.places.0'],
        ];
    }

    /**
     * @param  array<string, mixed>  $change
     */
    #[DataProvider('refusedPlaces')]
    public function test_a_place_with_a_wrong_field_is_refused(array $change): void
    {
        $dismissal = $this->dismissal();
        $dismissal['places'][1] = [...$dismissal['places'][1], ...$change];

        $this->saveDismissals([$dismissal], 1)->assertJsonValidationErrors('dismissals.0.places.1');
    }

    /**
     * @return array<string, array{array<string, mixed>}>
     */
    public static function refusedPlaces(): array
    {
        return [
            'an item the warning is not about' => [['id' => '0b7ad84e-6f3c-4d5e-9a55-0a4f3a0f6a11']],
            'an unknown key' => [['name' => 'Sofa']],
            'text for a number' => [['x' => '1200']],
            'a fraction' => [['width' => 600.5]],
            'too far away' => [['y' => 500001]],
            'no size' => [['depth' => 0]],
            'below the floor' => [['elevation' => -1]],
            'a full turn' => [['rotation' => 360]],
            'a rotation as text' => [['rotation' => '90']],
            'nothing' => [['height' => null]],
        ];
    }

    public function test_dismissals_at_their_limit_fit_in_one_save_and_more_are_refused(): void
    {
        $most = Limits::count('dismissals');
        $dismissals = array_map(fn (): array => $this->dismissal(), range(1, $most + 1));

        $this->saveDismissals($dismissals, 1)->assertJsonValidationErrors('dismissals');
        $this->saveDismissals(array_slice($dismissals, 1), 1)->assertOk();
    }

    public function test_another_user_can_neither_read_nor_change_the_dismissals(): void
    {
        $dismissals = [$this->dismissal()];
        $this->saveDismissals($dismissals, 1)->assertOk();

        $other = User::factory()->create();
        $own = Home::factory()->for($other)->create();
        $this->actingAs($other);

        $this->get(route('homes.show', $this->home))->assertNotFound();
        $this->saveDismissals([], 2)->assertNotFound();
        // Neither through a home of their own.
        $this->putJson(
            route('homes.variants.dismissals.save', [$own, $this->variant]),
            ['version' => 2, 'dismissals' => []],
        )->assertNotFound();

        auth()->logout();
        $this->saveDismissals([], 2)->assertUnauthorized();

        $this->assertSame($dismissals, $this->variant->fresh()->dismissals);
        $this->assertSame(2, $this->variant->fresh()->dismissals_version);
    }

    public function test_the_editor_and_the_server_know_the_same_kinds(): void
    {
        $source = file_get_contents(resource_path('js/editor/model/warnings.ts'));

        $this->assertSame(1, preg_match('/type WarningKind =([^;]+);/', (string) $source, $type));
        preg_match_all("/'(\w+)'/", $type[1], $kinds);
        $this->assertEqualsCanonicalizing($kinds[1], DismissalsDocument::KINDS);
    }

    public function test_the_synthetic_home_with_200_items_can_be_saved(): void
    {
        $this->seed(LibrarySeeder::class);
        $home = Home::factory()->furnished()->for($this->home->user)->create();
        $variant = $home->variants()->sole();

        $this->assertCount(200, $variant->items);
        $this->putJson(route('homes.plan.save', $home), ['version' => 1, 'plan' => $home->plan])->assertOk();
        $this->putJson(
            route('homes.variants.items.save', [$home, $variant]),
            ['version' => 1, 'items' => $variant->items],
        )->assertOk();
    }

    /**
     * @param  array<string, mixed>  $change
     * @return array<string, mixed>
     */
    private function dismissal(array $change = []): array
    {
        $ids = [(string) Str::uuid(), (string) Str::uuid()];

        return [
            'kind' => 'items_overlap',
            'ids' => $ids,
            'places' => array_map(fn (string $id): array => [
                'id' => $id,
                'x' => 1200,
                'y' => -900,
                'rotation' => 37.5,
                'width' => 1600,
                'depth' => 800,
                'height' => 750,
                'elevation' => 0,
            ], $ids),
            ...$change,
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $dismissals
     */
    private function saveDismissals(array $dismissals, int $version): TestResponse
    {
        return $this->putJson(
            route('homes.variants.dismissals.save', [$this->home, $this->variant]),
            ['version' => $version, 'dismissals' => $dismissals],
        );
    }
}
