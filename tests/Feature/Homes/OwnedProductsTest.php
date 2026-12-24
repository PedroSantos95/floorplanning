<?php

namespace Tests\Feature\Homes;

use App\Homes\Limits;
use App\Models\Home;
use App\Models\Product;
use App\Models\User;
use App\Models\Variant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\HttpFoundation\Response;
use Tests\TestCase;

/**
 * Which products of the shopping list the user already owns.
 */
class OwnedProductsTest extends TestCase
{
    use RefreshDatabase;

    private Home $home;

    private Variant $variant;

    private Product $sofa;

    protected function setUp(): void
    {
        parent::setUp();

        $user = User::factory()->create();
        $this->home = Home::factory()->for($user)->create();
        $this->variant = $this->home->variants()->sole();
        $this->sofa = Product::factory()->for($user)->create();
        $this->actingAs($user);
    }

    public function test_it_is_saved_with_the_variant_and_shown_again(): void
    {
        $second = Variant::factory()->for($this->home)->create();

        $this->saveOwned([$this->sofa->id])->assertOk()->assertExactJson(['version' => 2]);
        $this->saveOwned([$this->sofa->id])->assertOk()->assertExactJson(['version' => 2]);

        $this->get(route('homes.show', $this->home))->assertInertia(
            fn (AssertableInertia $page) => $page
                ->where('variants.0.owned', [$this->sofa->id])
                ->where('variants.0.ownedVersion', 2)
                ->where('variants.0.itemsVersion', 1)
                ->where('variants.1.owned', []),
        );

        $this->saveOwned([], 2)->assertOk()->assertExactJson(['version' => 3]);
        $this->assertSame([], $this->variant->fresh()->owned);
        $this->assertSame(1, $second->fresh()->owned_version);
    }

    public function test_a_save_from_an_older_version_is_refused(): void
    {
        $chair = Product::factory()->for($this->home->user)->create();

        $this->saveOwned([$this->sofa->id])->assertOk();
        $this->saveOwned([$chair->id])->assertConflict()->assertJson(['version' => 2]);
        $this->assertSame([$this->sofa->id], $this->variant->fresh()->owned);
    }

    public function test_a_variant_from_before_opens_and_can_be_saved(): void
    {
        $id = DB::table('variants')->insertGetId([
            'home_id' => $this->home->id, 'name' => 'Old', 'items' => '[]', 'items_version' => 4,
        ]);
        $this->variant = Variant::query()->findOrFail($id);

        $this->get(route('homes.show', $this->home))->assertInertia(
            fn (AssertableInertia $page) => $page->where('variants.1.owned', [])->where('variants.1.ownedVersion', 1),
        );
        $this->saveOwned([$this->sofa->id])->assertOk();
    }

    public function test_the_product_of_another_user_and_an_unknown_one_get_the_same_answer(): void
    {
        $foreign = Product::factory()->create()->id;

        $answers = array_map(
            fn (int $id): array => $this->saveOwned([$this->sofa->id, $id])->assertJsonValidationErrors('owned.1')->json(),
            [$foreign, 999999],
        );

        $this->assertSame($answers[0], $answers[1]);
        $this->assertSame([], $this->variant->fresh()->owned);
    }

    public function test_the_variant_of_another_user_or_home_cannot_be_changed(): void
    {
        $otherHome = Home::factory()->for($this->home->user)->create();
        $this->putJson(route('homes.variants.owned.save', [$otherHome, $this->variant]), ['version' => 1, 'owned' => []])->assertNotFound();

        $other = User::factory()->create();
        $own = Product::factory()->for($other)->create();
        $this->actingAs($other);
        $this->saveOwned([$own->id])->assertNotFound();
        $this->saveOwned([$this->sofa->id])->assertNotFound();

        $this->app['auth']->forgetGuards();
        $this->saveOwned([])->assertUnauthorized();
        $this->assertSame([], $this->variant->fresh()->owned);
    }

    public function test_a_second_user_gets_none_of_the_products(): void
    {
        $other = User::factory()->create();
        $this->actingAs($other)->get(route('homes.show', $this->home))->assertNotFound();

        $theirs = Home::factory()->for($other)->create();
        $this->get(route('homes.show', $theirs))->assertInertia(
            fn (AssertableInertia $page) => $page->has('products', 0)->where('variants.0.owned', []),
        );
    }

    public function test_a_deleted_product_does_not_stop_a_save(): void
    {
        $this->saveOwned([$this->sofa->id])->assertOk();
        $chair = Product::factory()->for($this->home->user)->create();
        $this->sofa->delete();

        $this->saveOwned([$this->sofa->id, $chair->id], 2)->assertOk();
    }

    #[DataProvider('refused')]
    public function test_what_is_not_a_list_of_products_is_refused(mixed $owned, string $error): void
    {
        $this->saveOwned($owned)->assertUnprocessable()->assertJsonValidationErrors($error);
        $this->assertSame([], $this->variant->fresh()->owned);
    }

    /**
     * @return array<string, array{mixed, string}>
     */
    public static function refused(): array
    {
        return [
            'nothing' => [null, 'owned'],
            'an object' => [['a' => 1], 'owned'],
            'text' => [['1'], 'owned.0'],
            'a fraction' => [[1.5], 'owned.0'],
            'zero' => [[0], 'owned.0'],
            'a list in it' => [[[1]], 'owned.0'],
        ];
    }

    public function test_a_product_is_in_the_list_once_and_the_list_has_a_limit(): void
    {
        $this->saveOwned(range(1, Limits::count('owned') + 1))->assertJsonValidationErrors('owned');
        $this->saveOwned([$this->sofa->id, $this->sofa->id])->assertJsonValidationErrors('owned.1');
    }

    /**
     * @return TestResponse<Response>
     */
    private function saveOwned(mixed $owned, int $version = 1): TestResponse
    {
        return $this->putJson(
            route('homes.variants.owned.save', [$this->home, $this->variant]),
            ['version' => $version, 'owned' => $owned],
        );
    }
}
