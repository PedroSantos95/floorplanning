<?php

namespace Tests\Feature\Settings;

use App\Models\Home;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class WalkSettingsTest extends TestCase
{
    use RefreshDatabase;

    private const array DEFAULTS = [
        'height' => 1700,
        'eyeHeights' => ['standing' => null, 'seated' => 1200, 'child' => 1000, 'wheelchair' => 1150],
    ];

    private const array OWN = [
        'height' => 1650,
        'eyeHeights' => ['standing' => 1900, 'seated' => 1180, 'child' => 950, 'wheelchair' => 1100],
    ];

    public function test_the_settings_apply_to_every_home_of_the_user(): void
    {
        $user = User::factory()->create();
        [$first, $second] = Home::factory()->count(2)->for($user)->create()->all();

        $this->actingAs($user);
        $this->assertWalkSettings(self::DEFAULTS, route('homes.show', $first));

        $this->putJson(route('walking.update'), self::OWN)->assertNoContent();

        foreach ([route('homes.show', $first), route('homes.show', $second), route('walking.edit')] as $url) {
            $this->assertWalkSettings(self::OWN, $url);
        }
    }

    public function test_the_standing_eye_height_can_follow_from_the_height_again(): void
    {
        $user = User::factory()->create();
        $following = [...self::OWN, 'eyeHeights' => [...self::OWN['eyeHeights'], 'standing' => null]];

        $this->actingAs($user);
        $this->putJson(route('walking.update'), self::OWN)->assertNoContent();
        $this->putJson(route('walking.update'), $following)->assertNoContent();

        $this->assertSame($following, $user->refresh()->walkSettings());
    }

    public function test_one_user_never_sees_or_changes_the_height_of_another(): void
    {
        [$user, $other] = User::factory()->count(2)->create()->all();
        $home = Home::factory()->for($other)->create();

        // The id of the other user in the request changes nothing.
        $this->actingAs($user)
            ->putJson(route('walking.update'), [...self::OWN, 'id' => $other->id, 'user_id' => $other->id])
            ->assertNoContent();

        $this->assertSame(self::OWN, $user->refresh()->walkSettings());
        $this->assertSame(self::DEFAULTS, $other->refresh()->walkSettings());

        $this->actingAs($other);
        $this->assertWalkSettings(self::DEFAULTS, route('homes.show', $home));
        $this->assertWalkSettings(self::DEFAULTS, route('walking.edit'));
    }

    public function test_the_heights_are_not_part_of_the_user_that_every_page_gets(): void
    {
        $this->actingAs(User::factory()->create());
        $this->putJson(route('walking.update'), self::OWN)->assertNoContent();

        $this->get(route('dashboard'))->assertInertia(fn (AssertableInertia $page) => $page
            ->has('auth.user.name')
            ->missing('auth.user.height_mm')
            ->missing('auth.user.standing_eye_height_mm'));
    }

    public function test_the_smallest_and_largest_values_are_accepted(): void
    {
        $this->actingAs(User::factory()->create());

        foreach ([[500, 300], [2500, 2500]] as [$height, $eye]) {
            $this->putJson(route('walking.update'), [
                'height' => $height,
                'eyeHeights' => ['standing' => $eye, 'seated' => $eye, 'child' => $eye, 'wheelchair' => $eye],
            ])->assertNoContent();
        }
    }

    /**
     * @param  array<string, mixed>  $change
     */
    #[DataProvider('invalidSettings')]
    public function test_a_value_that_is_not_allowed_stores_nothing(array $change, string $field): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)
            ->putJson(route('walking.update'), array_replace_recursive(self::OWN, $change))
            ->assertUnprocessable()
            ->assertJsonValidationErrorFor($field);

        $this->assertSame(self::DEFAULTS, $user->refresh()->walkSettings());
    }

    /**
     * @return array<string, array{array<string, mixed>, string}>
     */
    public static function invalidSettings(): array
    {
        return [
            'no height' => [['height' => null], 'height'],
            'too short' => [['height' => 499], 'height'],
            'too tall' => [['height' => 2501], 'height'],
            'not whole' => [['height' => 1650.5], 'height'],
            'text' => [['height' => '1650'], 'height'],
            'no preset' => [['eyeHeights' => ['seated' => null]], 'eyeHeights.seated'],
            'eyes too low' => [['eyeHeights' => ['child' => 299]], 'eyeHeights.child'],
            'eyes too high' => [['eyeHeights' => ['standing' => 2501]], 'eyeHeights.standing'],
            'standing not whole' => [['eyeHeights' => ['standing' => 1600.5]], 'eyeHeights.standing'],
            'unknown preset' => [['eyeHeights' => ['flying' => 2000]], 'eyeHeights'],
        ];
    }

    public function test_the_standing_eye_height_must_be_in_the_request(): void
    {
        $this->actingAs(User::factory()->create())
            ->putJson(route('walking.update'), [
                'height' => 1650,
                'eyeHeights' => ['seated' => 1180, 'child' => 950, 'wheelchair' => 1100],
            ])
            ->assertJsonValidationErrorFor('eyeHeights.standing');
    }

    public function test_a_guest_can_neither_read_nor_change_a_height(): void
    {
        $this->get(route('walking.edit'))->assertRedirect(route('login'));
        $this->putJson(route('walking.update'), self::OWN)->assertUnauthorized();
    }

    /**
     * @param  array<string, mixed>  $expected
     */
    private function assertWalkSettings(array $expected, string $url): void
    {
        $this->get($url)->assertInertia(fn (AssertableInertia $page) => $page->where('walkSettings', $expected));
    }
}
