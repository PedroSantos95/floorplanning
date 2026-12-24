<?php

namespace Tests\Feature\Homes;

use App\Homes\Limits;
use App\Models\Home;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class HomeSettingsTest extends TestCase
{
    use RefreshDatabase;

    private Home $home;

    protected function setUp(): void
    {
        parent::setUp();

        $user = User::factory()->create();
        $this->home = Home::factory()->for($user)->withRoom()->create();
        $this->actingAs($user);
    }

    public function test_the_walkway_width_is_saved_with_the_home_and_shown_again(): void
    {
        $plan = $this->home->plan;

        $this->saveSettings(['walkwayWidth' => 900], 1)->assertOk()->assertExactJson(['version' => 2]);
        // A repeated save changes nothing.
        $this->saveSettings(['walkwayWidth' => 900], 1)->assertOk()->assertExactJson(['version' => 2]);

        $this->get(route('homes.show', $this->home))->assertInertia(
            fn (AssertableInertia $page) => $page
                ->where('home.settings', [...Home::DEFAULT_SETTINGS, 'walkwayWidth' => 900])
                ->where('home.settingsVersion', 2)
                ->where('home.planVersion', 1),
        );
        $this->assertSame($plan, $this->home->fresh()->plan);
    }

    public function test_only_settings_that_differ_from_the_defaults_are_stored(): void
    {
        $this->saveSettings(['walkwayWidth' => 900], 1)->assertOk();
        $this->assertSame(['walkwayWidth' => 900], $this->home->fresh()->settings);

        $this->saveSettings([], 2)->assertOk()->assertExactJson(['version' => 3]);
        $this->assertSame([], $this->home->fresh()->settings);
    }

    public function test_a_home_from_before_the_setting_opens_with_the_default_and_keeps_its_others(): void
    {
        $id = DB::table('homes')->insertGetId([
            'user_id' => $this->home->user_id,
            'name' => 'Old',
            'plan' => json_encode($this->home->plan),
            'plan_version' => 4,
            'settings' => '{"wallHeight":2700}',
        ]);
        DB::table('variants')->insert(['home_id' => $id, 'name' => 'Main', 'items' => '[]', 'items_version' => 1]);
        $this->home = Home::query()->findOrFail($id);

        $this->get(route('homes.show', $this->home))->assertInertia(
            fn (AssertableInertia $page) => $page
                ->where('home.settings', [
                    'wallThickness' => 100, 'wallHeight' => 2700, 'walkwayWidth' => 600,
                    'outsideColour' => '#f1efea', 'ceilingColour' => '#f7f6f3',
                ])
                ->where('home.settingsVersion', 1),
        );

        $this->saveSettings(['wallHeight' => 2700, 'walkwayWidth' => 750], 1)->assertOk();
        $this->assertEquals(['wallHeight' => 2700, 'walkwayWidth' => 750], $this->home->fresh()->settings);
    }

    public function test_a_save_from_an_older_version_is_refused(): void
    {
        $this->saveSettings(['walkwayWidth' => 900], 1)->assertOk();
        $this->saveSettings(['walkwayWidth' => 700], 1)->assertConflict()->assertJson(['version' => 2]);
        $this->assertSame(['walkwayWidth' => 900], $this->home->fresh()->settings);
    }

    #[DataProvider('refusedWidths')]
    public function test_a_walkway_width_that_fails_the_check_is_not_stored(mixed $width): void
    {
        $this->saveSettings(['walkwayWidth' => $width], 1)->assertJsonValidationErrors('settings.walkwayWidth');
        $this->assertSame([], $this->home->fresh()->settings);
        $this->assertSame(1, $this->home->fresh()->settings_version);
    }

    /**
     * @return array<string, array{mixed}>
     */
    public static function refusedWidths(): array
    {
        return [
            'too narrow' => [299],
            'too wide' => [2001],
            'a fraction' => [600.5],
            'text' => ['600'],
            'nothing' => [null],
            'a list' => [[600]],
        ];
    }

    public function test_the_limits_themselves_and_only_known_settings_are_accepted(): void
    {
        [$min, $max] = Limits::range('walkwayWidth');

        $this->saveSettings(['walkwayWidth' => $min], 1)->assertOk();
        $this->saveSettings(['walkwayWidth' => $max], 2)->assertOk();
        $this->saveSettings(['colour' => 'red'], 3)->assertJsonValidationErrors('settings');
        $this->putJson(route('homes.settings.save', $this->home), ['version' => 3])
            ->assertJsonValidationErrors('settings');
    }

    public function test_the_colours_of_the_whole_home_are_saved_and_checked(): void
    {
        $colours = ['outsideColour' => '#e3d5bd', 'ceilingColour' => '#ffffff'];

        $this->saveSettings($colours, 1)->assertOk();
        $this->assertSame($colours, $this->home->fresh()->settings);

        foreach (['#FFFFFF', '#fff', 'white', '', null, 255, '#ffffff;', ['#ffffff']] as $wrong) {
            foreach (array_keys($colours) as $key) {
                $this->saveSettings([$key => $wrong], 2)->assertJsonValidationErrors("settings.{$key}");
            }
        }

        $this->assertSame($colours, $this->home->fresh()->settings);
    }

    public function test_another_user_can_neither_read_nor_change_the_settings(): void
    {
        $this->saveSettings(['walkwayWidth' => 900], 1)->assertOk();

        $this->actingAs(User::factory()->create());
        $this->get(route('homes.show', $this->home))->assertNotFound();
        $this->saveSettings(['walkwayWidth' => 700], 2)->assertNotFound();

        auth()->logout();
        $this->saveSettings(['walkwayWidth' => 700], 2)->assertUnauthorized();

        $this->assertSame(['walkwayWidth' => 900], $this->home->fresh()->settings);
        $this->assertSame(2, $this->home->fresh()->settings_version);
    }

    /**
     * @param  array<string, mixed>  $change
     */
    private function saveSettings(array $change, int $version): TestResponse
    {
        return $this->putJson(route('homes.settings.save', $this->home), [
            'version' => $version,
            'settings' => [...Home::DEFAULT_SETTINGS, ...$change],
        ]);
    }
}
