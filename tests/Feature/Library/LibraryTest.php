<?php

namespace Tests\Feature\Library;

use App\Models\Home;
use App\Models\LibraryModel;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Database\Seeders\LibrarySeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Route;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class LibraryTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_seeder_stores_every_model_of_the_catalogue(): void
    {
        $this->seed(LibrarySeeder::class);

        $catalogue = File::json(resource_path('library/catalogue.json'));
        $this->assertSame(
            array_column($catalogue['models'], 'id'),
            LibraryModel::query()->orderBy('position')->pluck('id')->all(),
        );

        $lamp = LibraryModel::query()->findOrFail('ceiling-lamp-pendant');
        $this->assertSame('Pendant lamp', $lamp->name);
        $this->assertSame('ceiling-lamp', $lamp->category);
        $this->assertSame('ceiling', $lamp->mount);
        $this->assertSame('above', $lamp->layer);
        $this->assertSame('oval', $lamp->outline);
        $this->assertSame([1, 0], LibraryModel::findOrFail('sofa-chaise')->forEditor()['outline'][1]);
        $this->assertTrue($lamp->emits_light);
        $this->assertSame(['kind' => 'spot', 'at' => [0, 92, 0], 'strength' => 3], $lamp->forEditor()['light']);
        $this->assertSame(
            LibraryModel::query()->where('emits_light', true)->pluck('id')->all(),
            LibraryModel::query()->whereNotNull('light')->pluck('id')->all(),
        );
        $this->assertSame([420, 420, 900], [$lamp->width_mm, $lamp->depth_mm, $lamp->height_mm]);
        $this->assertSame([200, 800], [$lamp->min_width_mm, $lamp->max_width_mm]);

        $source = $catalogue['sources']['own'];
        $this->assertSame($source['url'], $lamp->source_url);
        $this->assertSame($source['author'], $lamp->author);
        $this->assertSame($source['licence'], $lamp->licence);
        $this->assertSame($source['checkedOn'], $lamp->licence_checked_on->toDateString());
    }

    public function test_lamps_from_before_shine_like_those_of_the_catalogue(): void
    {
        $this->seed(LibrarySeeder::class);
        $lights = fn (): array => LibraryModel::query()->whereNotNull('light')->pluck('light', 'id')->sortKeys()->all();
        $seeded = $lights();
        $migration = require database_path('migrations/2026_12_24_030000_add_light_to_library_models_table.php');

        $migration->down();
        $migration->up();

        $this->assertCount(7, $seeded);
        $this->assertEquals($seeded, $lights());
    }

    public function test_the_box_can_get_any_ordinary_size(): void
    {
        $this->seed(LibrarySeeder::class);

        $box = LibraryModel::query()->findOrFail('box');

        $this->assertFalse($box->keeps_proportions);
        $this->assertLessThanOrEqual(10, $box->min_width_mm);
        $this->assertGreaterThanOrEqual(5000, $box->max_width_mm);
        $this->assertGreaterThanOrEqual(5000, $box->max_depth_mm);
        $this->assertGreaterThanOrEqual(5000, $box->max_height_mm);
    }

    public function test_seeding_again_restores_models_and_keeps_ids_and_homes(): void
    {
        $home = Home::factory()->withRoom()->create();
        $this->seed(LibrarySeeder::class);
        $before = DB::table('library_models')->orderBy('id')->get()->all();

        DB::table('library_models')->where('id', 'box')->update(['name' => 'Changed', 'width_mm' => 1]);
        DB::table('library_models')->where('id', 'desk-simple')->delete();
        DB::table('library_models')->insert([...(array) $before[0], 'id' => 'retired-model']);
        $this->seed(LibrarySeeder::class);

        $this->assertDatabaseHas('library_models', ['id' => 'retired-model']);
        $this->assertEquals(
            $before,
            DB::table('library_models')->where('id', '!=', 'retired-model')->orderBy('id')->get()->all(),
        );
        $this->assertEquals($home->plan, $home->fresh()?->plan);
    }

    public function test_seeding_the_database_includes_the_library(): void
    {
        $this->seed(DatabaseSeeder::class);

        $this->assertDatabaseHas('library_models', ['id' => 'box']);
        $this->assertDatabaseHas('users', ['email' => 'test@example.com']);
    }

    public function test_every_user_gets_the_same_library_in_the_editor(): void
    {
        $this->seed(LibrarySeeder::class);
        $libraries = [];

        foreach (User::factory()->count(2)->create() as $user) {
            $home = Home::factory()->for($user)->create();

            $this->actingAs($user)
                ->get(route('homes.show', $home))
                ->assertInertia(function (Assert $page) use (&$libraries): void {
                    $page->component('editor/Show')
                        ->has('library', LibraryModel::query()->count())
                        ->where('library.0', [
                            'id' => 'sofa-two-seat',
                            'name' => 'Two-seat sofa',
                            'category' => 'sofa',
                            'width' => 1600,
                            'depth' => 900,
                            'height' => 820,
                            'limits' => [
                                'width' => ['min' => 1300, 'max' => 2000],
                                'depth' => ['min' => 750, 'max' => 1100],
                                'height' => ['min' => 650, 'max' => 1000],
                            ],
                            'mount' => 'floor',
                            'layer' => 'beside',
                            'outline' => 'rectangle',
                            'emitsLight' => false,
                            'light' => null,
                            'tintable' => true,
                            'keepsProportions' => false,
                            'modelUrl' => asset('library/sofa-two-seat.glb'),
                            'pictureUrl' => asset('library/sofa-two-seat.webp'),
                        ]);
                    $libraries[] = $page->toArray()['props']['library'];
                });
        }

        $this->assertSame($libraries[0], $libraries[1]);
    }

    public function test_the_library_has_no_address_that_changes_it(): void
    {
        foreach (Route::getRoutes()->getRoutes() as $route) {
            $this->assertStringNotContainsStringIgnoringCase('library', $route->uri().$route->getActionName());
        }
    }

    public function test_a_saved_home_cannot_bring_its_own_library(): void
    {
        $this->seed(LibrarySeeder::class);
        $user = User::factory()->create();
        $home = Home::factory()->for($user)->create();
        $before = DB::table('library_models')->get()->all();

        $this->actingAs($user)->patch(route('homes.update', $home), [
            'name' => 'Mine',
            'library' => [['id' => 'box', 'name' => 'Changed']],
        ])->assertRedirect();

        $this->assertEquals($before, DB::table('library_models')->get()->all());
    }

    public function test_the_editor_opens_before_the_library_is_installed(): void
    {
        $user = User::factory()->create();
        $home = Home::factory()->for($user)->create();

        $this->actingAs($user)
            ->get(route('homes.show', $home))
            ->assertInertia(fn (Assert $page) => $page->where('library', []));
    }
}
