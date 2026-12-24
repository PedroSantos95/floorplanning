<?php

namespace Tests\Feature\Homes;

use App\Homes\PlanDocument;
use App\Models\Home;
use App\Models\User;
use App\Models\Variant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class ManageHomesTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_list_shows_only_the_users_own_homes_without_their_plans(): void
    {
        $user = User::factory()->create();
        Home::factory()->create(['name' => 'Someone else']);
        Home::factory()->for($user)->create(['name' => 'Older', 'updated_at' => now()->subDay()]);
        Home::factory()->for($user)->create(['name' => 'Newer']);

        $this->actingAs($user)
            ->get(route('dashboard'))
            ->assertInertia(fn (Assert $page) => $page
                ->component('Dashboard')
                ->has('homes', 2)
                ->where('homes.0.name', 'Newer')
                ->where('homes.1.name', 'Older')
                ->missing('homes.0.plan'));
    }

    public function test_a_new_home_has_an_empty_plan_and_one_variant_named_main(): void
    {
        $user = User::factory()->create();

        $response = $this->actingAs($user)->post(route('homes.store'), ['name' => 'Flat in Porto']);

        $home = $user->homes()->sole();
        $response->assertRedirect(route('homes.show', $home));
        $this->assertSame('Flat in Porto', $home->name);
        $this->assertSame(PlanDocument::empty(), $home->plan);
        $this->assertSame(1, $home->plan_version);

        $variant = $home->variants()->sole();
        $this->assertSame('Main', $variant->name);
        $this->assertSame([], $variant->items);
        $this->assertSame(1, $variant->items_version);
    }

    public function test_the_owner_of_a_new_home_is_always_the_signed_in_user(): void
    {
        $user = User::factory()->create();
        $other = User::factory()->create();

        $this->actingAs($user)->post(route('homes.store'), ['name' => 'Mine', 'user_id' => $other->id]);

        $this->assertSame($user->id, Home::query()->sole()->user_id);
    }

    public function test_a_home_needs_a_name_of_at_most_100_characters(): void
    {
        $user = User::factory()->create();
        $home = Home::factory()->for($user)->create(['name' => 'Before']);
        $this->actingAs($user);

        foreach (['', '   ', str_repeat('a', 101)] as $name) {
            $this->post(route('homes.store'), ['name' => $name])->assertSessionHasErrors('name');
            $this->patch(route('homes.update', $home), ['name' => $name])->assertSessionHasErrors('name');
        }

        $this->assertSame('Before', $user->homes()->sole()->name);
    }

    public function test_opening_a_home_loads_its_plan_and_its_variant(): void
    {
        $user = User::factory()->create();
        $home = Home::factory()->for($user)->withRoom()->create();

        $this->actingAs($user)
            ->get(route('homes.show', $home))
            ->assertInertia(fn (Assert $page) => $page
                ->component('editor/Show')
                ->where('home.name', $home->name)
                ->where('home.plan', $home->plan)
                ->has('home.plan.walls', 4)
                ->where('home.planVersion', 1)
                ->where('home.settings', [
                    'wallThickness' => 100, 'wallHeight' => 2500, 'walkwayWidth' => 600,
                    'outsideColour' => '#f1efea', 'ceilingColour' => '#f7f6f3',
                ])
                ->where('home.settingsVersion', 1)
                ->where('variants.0.name', 'Main')
                ->where('variants.0.items', [])
                ->where('variants.0.itemsVersion', 1));
    }

    public function test_renaming_a_home_leaves_its_plan_alone(): void
    {
        $user = User::factory()->create();
        $home = Home::factory()->for($user)->withRoom()->create();

        $this->actingAs($user)
            ->patch(route('homes.update', $home), ['name' => 'Renamed', 'plan' => [], 'plan_version' => 9])
            ->assertRedirect(route('dashboard'));

        $stored = $home->fresh();
        $this->assertSame('Renamed', $stored->name);
        $this->assertSame($home->plan, $stored->plan);
        $this->assertSame(1, $stored->plan_version);
    }

    public function test_deleting_a_home_deletes_its_variants_and_nothing_else(): void
    {
        $user = User::factory()->create();
        [$home, $kept] = Home::factory(2)->for($user)->create();

        $this->actingAs($user)
            ->delete(route('homes.destroy', $home))
            ->assertRedirect(route('dashboard'));

        $this->assertTrue($user->homes()->sole()->is($kept));
        $this->assertSame($kept->id, Variant::query()->sole()->home_id);
    }

    public function test_deleting_an_account_deletes_its_homes(): void
    {
        $home = Home::factory()->create();

        $home->user->delete();

        $this->assertDatabaseEmpty('homes');
        $this->assertDatabaseEmpty('variants');
    }

    public function test_another_users_home_answers_404_and_stays_unchanged(): void
    {
        $home = Home::factory()->withRoom()->create();
        $variant = $home->variants()->sole();
        $before = [$home->fresh()->getAttributes(), $variant->fresh()->getAttributes()];

        $this->actingAs(User::factory()->create());

        $this->get(route('homes.show', $home))->assertNotFound();
        $this->patch(route('homes.update', $home), ['name' => 'Taken'])->assertNotFound();
        $this->delete(route('homes.destroy', $home))->assertNotFound();
        $this->putJson(route('homes.plan.save', $home), ['version' => 1, 'plan' => PlanDocument::empty()])->assertNotFound();
        $this->putJson(route('homes.variants.items.save', [$home, $variant]), ['version' => 1, 'items' => []])->assertNotFound();
        // An invalid save does not reveal the home either.
        $this->putJson(route('homes.plan.save', $home), [])->assertNotFound();

        $this->assertSame($before, [$home->fresh()->getAttributes(), $variant->fresh()->getAttributes()]);
    }

    public function test_a_variant_is_reached_only_through_its_own_home(): void
    {
        $user = User::factory()->create();
        $own = Home::factory()->for($user)->create();
        $foreignVariant = Home::factory()->create()->variants()->sole();

        $this->actingAs($user)
            ->putJson(route('homes.variants.items.save', [$own, $foreignVariant]), ['version' => 1, 'items' => []])
            ->assertNotFound();
    }

    public function test_a_home_that_does_not_exist_answers_404(): void
    {
        $this->actingAs(User::factory()->create());

        $this->get('/homes/999')->assertNotFound();
        $this->get('/homes/abc')->assertNotFound();
    }

    public function test_guests_and_unverified_users_have_no_access(): void
    {
        $home = Home::factory()->create();

        $this->get(route('homes.show', $home))->assertRedirect(route('login'));
        $this->post(route('homes.store'), ['name' => 'Guest'])->assertRedirect(route('login'));
        $this->putJson(route('homes.plan.save', $home), [])->assertUnauthorized();

        $unverified = User::factory()->unverified()->create();
        $this->actingAs($unverified)
            ->post(route('homes.store'), ['name' => 'Unverified'])
            ->assertRedirect(route('verification.notice'));

        $this->assertDatabaseCount('homes', 1);
    }
}
