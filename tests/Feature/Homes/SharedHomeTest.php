<?php

namespace Tests\Feature\Homes;

use App\Homes\ItemsDocument;
use App\Homes\PlanDocument;
use App\Homes\SettingsDocument;
use App\Models\Home;
use App\Models\PartsList;
use App\Models\Product;
use App\Models\ShareLink;
use App\Models\User;
use App\Models\Variant;
use App\Products\Parts\CheckedParts;
use Database\Factories\HomeFactory;
use Database\Seeders\LibrarySeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Inertia\DevTools\DevTools;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\Response;
use Tests\TestCase;

/**
 * What someone with a share link gets. Nobody has to sign in for it, so these
 * tests name every field.
 */
class SharedHomeTest extends TestCase
{
    use RefreshDatabase;

    private const array PLAN = ['schema', 'vertices', 'walls', 'openings', 'rooms', 'sun'];

    private const array VERTEX = ['id', 'x', 'y'];

    private const array WALL = ['id', 'start', 'end', 'thickness', 'height', 'leftColour', 'rightColour'];

    private const array WINDOW = ['id', 'wallId', 'type', 'offset', 'width', 'height', 'sill'];

    private const array DOOR = [...self::WINDOW, 'hinge', 'swing'];

    private const array ROOM = ['id', 'x', 'y', 'name', 'wallColour', 'floorMaterial', 'floorColour', 'floorRotation'];

    /** The other settings are for drawing and checking. */
    private const array SETTINGS = ['outsideColour', 'ceilingColour'];

    private const array SUN = ['northDeg', 'latitude', 'longitude', 'date', 'timeMinutes'];

    private const array ITEM = [
        'id', 'libraryModelId', 'x', 'y', 'rotation', 'width', 'depth', 'height', 'elevation', 'mount', 'colour',
        'lightOn', 'lightStrength', 'lightColour',
    ];

    private Home $home;

    private Variant $variant;

    private string $token;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(LibrarySeeder::class);
        $owner = User::factory()->create(['name' => 'Olga Owner', 'email' => 'olga@example.com']);
        $owner->saveWalkSettings(1912, ['standing' => 1801, 'seated' => 1301, 'child' => 1001, 'wheelchair' => 1151]);

        $plan = HomeFactory::plan([[0, 0], [4200, 0], [4200, 3500], [0, 3500]], [[0, 1], [1, 2], [2, 3], [3, 0]], [
            ['wall' => 0, 'type' => 'door', 'offset' => 1000, 'width' => 800, 'height' => 2000, 'sill' => 0, 'hinge' => 'left', 'swing' => 'right'],
            ['wall' => 2, 'type' => 'window', 'offset' => 1000, 'width' => 800, 'height' => 1200, 'sill' => 900],
        ]);
        $paint = ['wallColour' => '#4f7396', 'floorMaterial' => 'oak-parquet', 'floorColour' => '#cbb89c', 'floorRotation' => 90];

        $this->home = Home::factory()->for($owner)->withPlan([
            ...$plan,
            'walls' => array_map(fn (array $wall): array => [...$wall, 'leftColour' => '#ffffff', 'rightColour' => '#c98a6b'], $plan['walls']),
            'rooms' => [['id' => (string) Str::uuid(), 'x' => 2000, 'y' => 2000, 'name' => 'Bedroom', ...$paint]],
            'measurements' => [['id' => (string) Str::uuid(), 'start' => ['x' => 100, 'y' => 100], 'end' => ['x' => 900, 'y' => 100]]],
            'sun' => ['northDeg' => 90, 'latitude' => 41.1579, 'longitude' => -8.6291, 'date' => '2026-06-21', 'timeMinutes' => 1080],
        ])->create(['name' => 'Secret Street 12', 'settings' => ['walkwayWidth' => 913, 'outsideColour' => '#e3d5bd']]);
        $this->variant = $this->home->variants()->sole();
        $this->variant->forceFill(['name' => 'Private name', 'items' => [$this->item()]])->save();
        [, $this->token] = ShareLink::createFor($this->variant);
    }

    public function test_a_visitor_gets_these_fields_and_no_others(): void
    {
        $page = $this->visit()->assertOk()->inertiaPage();

        $this->assertSame('shared/Show', $page['component']);
        $this->assertKeys(['errors', 'name', 'home', 'walkSettings'], $page['props']);
        $this->assertSame([], (array) $page['props']['errors']);
        $this->assertSame(config('app.name'), $page['props']['name']);
        $this->assertSame([], $page['flash'] ?? []);

        $home = $page['props']['home'];
        $this->assertKeys(['plan', 'settings', 'items', 'library', 'customModels'], $home);
        $this->assertSame([], $home['customModels']);
        $this->assertKeys(self::PLAN, $home['plan']);
        $this->assertKeys(self::SUN, $home['plan']['sun']);
        $this->assertEachHasKeys(self::VERTEX, $home['plan']['vertices'], 4);
        $this->assertEachHasKeys(self::WALL, $home['plan']['walls'], 4);
        $this->assertEachHasKeys(self::ROOM, $home['plan']['rooms'], 1);
        $this->assertCount(2, $home['plan']['openings']);
        $this->assertKeys(self::DOOR, $home['plan']['openings'][0]);
        $this->assertKeys(self::WINDOW, $home['plan']['openings'][1]);
        $this->assertEachHasKeys(self::ITEM, $home['items'], 1);
        // Only the one model that is used, and not where it came from.
        $this->assertEachHasKeys(['id', 'name', 'width', 'depth', 'height', 'outline', 'modelUrl', 'tintable', 'light'], $home['library'], 1);

        // What is there is what the owner has.
        $this->assertEquals(Arr::except($this->home->plan, 'measurements'), $home['plan']);
        $this->assertEquals($this->variant->items, $home['items']);
        // A colour the owner has not changed is there too.
        $this->assertSame(['outsideColour' => '#e3d5bd', 'ceilingColour' => Home::DEFAULT_SETTINGS['ceilingColour']], $home['settings']);

        // The defaults and not the heights of the owner.
        $this->assertSame((new User)->walkSettings(), $page['props']['walkSettings']);
    }

    public function test_the_plan_can_draw_a_round_model_round(): void
    {
        $this->variant->forceFill(['items' => [
            [...$this->item(), 'libraryModelId' => 'dining-table-round', 'width' => 1100, 'depth' => 1100, 'height' => 750],
        ]])->save();

        $home = $this->visit()->assertOk()->inertiaPage()['props']['home'];

        $this->assertSame(['oval'], array_column($home['library'], 'outline'));
    }

    public function test_a_field_that_is_stored_later_does_not_become_public_by_itself(): void
    {
        $add = fn (array $entries): array => array_map(fn (array $entry): array => [...$entry, 'later' => 'LEAKED'], $entries);
        $plan = $this->home->plan;

        foreach (['vertices', 'walls', 'openings', 'rooms'] as $list) {
            $plan[$list] = $add($plan[$list]);
        }

        $this->home->forceFill([
            'plan' => [...$plan, 'later' => ['LEAKED'], 'sun' => [...$plan['sun'], 'later' => 'LEAKED']],
            'settings' => ['later' => 'LEAKED'],
        ])->save();
        $this->variant->forceFill(['items' => $add([[...$this->item(), 'productId' => 987654, 'note' => 'LEAKED']])])->save();

        $answer = $this->visit()->assertOk();

        $this->assertStringNotContainsString('LEAKED', (string) $answer->getContent());
        $this->assertStringNotContainsString('987654', (string) $answer->getContent());
    }

    public function test_an_item_of_a_product_is_shared_at_its_size_and_colour_without_the_product(): void
    {
        $product = Product::factory()->for($this->home->user)->create(['name' => 'Secret sofa', 'url' => 'https://shop.example/secret-sofa', 'price' => 7654321]);
        $item = [...$this->item(), 'width' => 3300, 'colour' => '#c0ffee'];
        $this->variant->forceFill(['items' => [[...$item, 'productId' => $product->id]], 'owned' => [$product->id, 8765432]])->save();

        $answer = $this->visit()->assertOk();

        $this->assertEquals([$item], $answer->inertiaPage()['props']['home']['items']);

        foreach (['productId', 'Secret sofa', 'shop.example', 'secret-sofa', 'photo', '7654321', '8765432', 'owned', 'price', 'currency', 'EUR'] as $private) {
            $this->assertStringNotContainsString($private, (string) $answer->getContent());
        }
    }

    public function test_a_custom_model_is_shared_as_shapes_and_colours_alone(): void
    {
        $product = $this->productWithCustomModel($this->home->user, ['name' => 'Secret sofa', 'url' => 'https://shop.example/secret-sofa']);
        $second = $this->productWithCustomModel($this->home->user);
        $foreign = $this->productWithCustomModel(User::factory()->create());
        $of = fn (Product|int $product): array => [
            ...$this->item(), 'id' => (string) Str::uuid(), 'productId' => is_int($product) ? $product : $product->id, 'modelSource' => 'custom',
        ];
        $library = [...$of($product), 'modelSource' => null];
        unset($library['modelSource']);
        $items = [$of($second), $of($product), $of($second), $library, $of($foreign), $of(987654)];
        $this->variant->forceFill(['items' => $items])->save();

        $answer = $this->visit()->assertOk();
        $home = $answer->inertiaPage()['props']['home'];

        // An item names its model by the place in the list. The last three show
        // the model of the library.
        $this->assertSame([1, 0, 1, null, null, null], array_map(fn (array $item): ?int => $item['customModel'] ?? null, $home['items']));
        $this->assertKeys([...self::ITEM, 'customModel'], $home['items'][0]);
        $this->assertKeys(self::ITEM, $home['items'][3]);
        $this->assertEachHasKeys(['parts', 'outline', 'top'], $home['customModels'], 2);
        $this->assertEachHasKeys(['shape', 'size', 'position', 'rotation', 'color', 'radius', 'points'], $home['customModels'][0]['parts'], 34);
        $this->assertKeys(['color', 'points'], $home['customModels'][0]['top'][0]);

        foreach (['productId', 'modelSource', 'Secret sofa', 'shop.example', 'secret-sofa', 'photo', 'cushion', '987654'] as $private) {
            $this->assertStringNotContainsString($private, (string) $answer->getContent());
        }
    }

    /**
     * When this fails, a document has a new field. Decide whether someone with a
     * share link may see it. If so, add it to SharedHome and to the list above.
     * If not, leave it out of SharedHome and subtract it here, with the reason.
     */
    public function test_it_is_decided_for_every_field_of_the_documents_whether_it_is_shared(): void
    {
        $keysIn = function (array $rules): array {
            foreach ($rules as $rule) {
                if (is_string($rule) && str_starts_with($rule, 'array:')) {
                    return explode(',', Str::after($rule, 'array:'));
                }
            }

            $this->fail('This part of a document does not name its fields.');
        };
        $lists = PlanDocument::entryRules();

        // Measured distances are notes of the owner, so they are not shared.
        $this->assertEqualsCanonicalizing([...self::PLAN, 'measurements'], $keysIn(PlanDocument::rules()['plan']));
        $this->assertEqualsCanonicalizing(self::SUN, $keysIn(PlanDocument::rules()['plan.sun']));
        $this->assertEqualsCanonicalizing(['plan.vertices', 'plan.walls', 'plan.openings', 'plan.rooms', 'plan.measurements'], array_keys($lists));
        $this->assertEqualsCanonicalizing(self::VERTEX, $keysIn($lists['plan.vertices']['']));
        $this->assertEqualsCanonicalizing(self::WALL, $keysIn($lists['plan.walls']['']));
        $this->assertEqualsCanonicalizing(self::DOOR, $keysIn($lists['plan.openings']['']));
        $this->assertEqualsCanonicalizing(self::ROOM, $keysIn($lists['plan.rooms']['']));
        // Which product an item is belongs to the owner, so it is not shared.
        // Its custom model is, as `customModel` in place of `modelSource`.
        $this->assertEqualsCanonicalizing([...self::ITEM, 'productId', 'modelSource'], $keysIn(ItemsDocument::entryRules()['items']['']));
        $this->assertEqualsCanonicalizing([...self::SETTINGS, 'wallThickness', 'wallHeight', 'walkwayWidth'], $keysIn(SettingsDocument::rules()['settings']));
    }

    public function test_nothing_about_the_owner_the_home_or_its_other_variants_is_in_the_page(): void
    {
        Variant::factory()->for($this->home)->create(['name' => 'Other variant', 'items' => [[...$this->item(), 'x' => 123321]]]);
        $this->variant->forceFill(['dismissals' => [['kind' => 'dismissed_kind', 'ids' => [], 'places' => []]]])->save();
        $this->home->planImage()->make()->forceFill([
            'path' => 'plan-images/private.png', 'width' => 10, 'height' => 10,
            'placement' => ['x' => 0, 'y' => 0, 'rotation' => 0, 'mmPerPixel' => null, 'opacity' => 50, 'hidden' => false],
        ])->save();

        $html = (string) $this->visit()->assertOk()->getContent();

        foreach (['Olga', 'olga@', 'Secret Street', 'Private name', 'Other variant', '123321', 'dismissed_kind', 'plan-images', 'mmPerPixel', '1912', 'walkwayWidth', '"user"', 'aiConnected', 'csrf'] as $private) {
            $this->assertStringNotContainsString($private, $html);
        }
    }

    public function test_the_page_is_the_same_whoever_is_signed_in(): void
    {
        $visitor = $this->visit()->assertOk();

        Inertia::share('auth', ['user' => 'LEAKED']);

        foreach ([$this->home->user, User::factory()->create()] as $user) {
            $answer = $this->actingAs($user)->withSession(['errors' => null, 'inertia.flash_data' => ['toast' => 'LEAKED']])->visit()->assertOk();

            $this->assertSame($visitor->inertiaPage(), $answer->inertiaPage());
            $this->assertSame([], $answer->headers->getCookies());
        }
    }

    public function test_the_address_is_stored_nowhere(): void
    {
        config(['session.driver' => 'database', 'inertia.devtools.enabled' => true]);

        $this->visit()->assertOk()->assertHeaderMissing('X-Inertia-Devtools-Id');

        $this->assertSame(0, DB::table('sessions')->count());
        $this->assertDatabaseMissing('share_links', ['token_hash' => $this->token]);
        $this->assertDatabaseHas('share_links', ['token_hash' => hash('sha256', $this->token)]);

        // The developer tools of Inertia write every other page to a file.
        $home = route('homes.show', $this->home, false);
        $this->assertTrue(DevTools::enabledForRequest(Request::create($home)));
        $this->assertFalse(DevTools::enabledForRequest(Request::create(route('shared.show', $this->token, false))));
        $this->assertFalse(DevTools::enabledForRequest(Request::create(route('homes.share-links.store', [$this->home, $this->variant], false))));
    }

    public function test_search_engines_caches_and_other_sites_do_not_get_the_address(): void
    {
        foreach ([$this->visit()->assertOk(), $this->visit('wrong')->assertNotFound()] as $answer) {
            $answer->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
            $answer->assertHeader('Referrer-Policy', 'no-referrer');
            $this->assertStringContainsString('no-store', (string) $answer->headers->get('Cache-Control'));
        }
    }

    public function test_a_change_of_the_owner_is_there_on_the_next_visit(): void
    {
        $this->actingAs($this->home->user)->putJson(
            route('homes.variants.items.save', [$this->home, $this->variant]),
            ['version' => 1, 'items' => [[...$this->item(), 'x' => 2222]]],
        )->assertOk();

        $this->assertSame(2222, $this->visit()->inertiaPage()['props']['home']['items'][0]['x']);
    }

    public function test_every_link_that_does_not_work_gets_the_same_answer(): void
    {
        $last = substr($this->token, -1);
        $altered = substr($this->token, 0, -1).($last === '0' ? '1' : '0');
        $expected = $this->unavailable('never-existed');

        $this->assertSame('shared/Unavailable', $expected['component']);
        $this->assertKeys(['errors', 'name'], $expected['props']);

        foreach ([$altered, strtoupper($this->token).'A', $this->token.'/plan', '0', hash('sha256', $this->token), str_repeat('a', 5000)] as $token) {
            $this->assertEquals($expected, $this->unavailable($token));
        }

        // The address with the right token still works after all this.
        $this->visit()->assertOk();

        ShareLink::query()->sole()->revoke();
        $this->assertEquals($expected, $this->unavailable($this->token));
    }

    public function test_the_link_ends_with_its_variant_its_home_and_its_user(): void
    {
        $expected = $this->unavailable('never-existed');
        $second = Variant::factory()->for($this->home)->create();
        [, $ofSecond] = ShareLink::createFor($second);
        $owner = $this->home->user;
        $otherHome = Home::factory()->for($owner)->create();
        [, $ofOtherHome] = ShareLink::createFor($otherHome->variants()->sole());

        $this->actingAs($owner)->deleteJson(route('homes.variants.destroy', [$this->home, $second]))->assertNoContent();
        $this->assertEquals($expected, $this->unavailable($ofSecond));
        $this->visit()->assertOk();

        $this->actingAs($owner)->delete(route('homes.destroy', $this->home))->assertRedirect();
        $this->assertEquals($expected, $this->unavailable($this->token));
        $this->visit($ofOtherHome)->assertOk();

        $owner->delete();
        $this->assertEquals($expected, $this->unavailable($ofOtherHome));
        $this->assertSame(0, ShareLink::query()->count());
    }

    public function test_nothing_can_be_changed_through_a_link(): void
    {
        $before = [$this->home->fresh(), $this->variant->fresh()];

        foreach (['post', 'put', 'patch', 'delete'] as $method) {
            $this->json($method, "/share/{$this->token}", ['items' => []])->assertMethodNotAllowed();
            $this->json($method, "/share/{$this->token}/items", ['items' => []])->assertMethodNotAllowed();
        }

        // What the editor uses to save asks a visitor to sign in.
        $this->putJson(route('homes.plan.save', $this->home), ['version' => 1])->assertUnauthorized();
        $this->putJson(route('homes.settings.save', $this->home), ['version' => 1])->assertUnauthorized();
        $this->putJson(route('homes.variants.items.save', [$this->home, $this->variant]), ['version' => 1, 'items' => []])->assertUnauthorized();
        $this->putJson(route('homes.variants.dismissals.save', [$this->home, $this->variant]), ['version' => 1])->assertUnauthorized();
        $this->putJson(route('homes.variants.owned.save', [$this->home, $this->variant]), ['version' => 1, 'owned' => []])->assertUnauthorized();
        $this->patchJson(route('homes.variants.update', [$this->home, $this->variant]), ['name' => 'Taken'])->assertUnauthorized();
        $this->putJson(route('walking.update'), [])->assertUnauthorized();

        $this->assertEquals($before, [$this->home->fresh(), $this->variant->fresh()]);
    }

    public function test_requests_are_limited_for_each_address_whether_the_link_works_or_not(): void
    {
        for ($count = 0; $count < 30; $count++) {
            $this->visit()->assertOk();
            $this->visit("guess-{$count}")->assertNotFound();
        }

        $this->visit()->assertTooManyRequests()->assertHeader('Referrer-Policy', 'no-referrer');
        $this->visit('another-guess')->assertTooManyRequests();

        $this->withServerVariables(['REMOTE_ADDR' => '192.0.2.7'])->visit()->assertOk();
        $this->withServerVariables(['REMOTE_ADDR' => '127.0.0.1']);
        $this->travel(61)->seconds();
        $this->visit()->assertOk();
    }

    /**
     * @return TestResponse<Response>
     */
    private function visit(?string $token = null): TestResponse
    {
        return $this->get('/share/'.($token ?? $this->token));
    }

    /**
     * The whole answer to a link that does not work, but for its own address.
     *
     * @return array<string, mixed>
     */
    private function unavailable(string $token): array
    {
        $answer = $this->visit($token)->assertNotFound();
        $headers = $answer->headers->all();
        unset($headers['date'], $headers['x-ratelimit-remaining']);

        return [...$answer->inertiaPage(), 'url' => null, 'headers' => $headers];
    }

    /**
     * @param  list<string>  $keys
     * @param  array<array-key, mixed>  $entry
     */
    private function assertKeys(array $keys, array $entry): void
    {
        $this->assertEqualsCanonicalizing($keys, array_keys($entry));
    }

    /**
     * @param  list<string>  $keys
     * @param  list<array<string, mixed>>  $entries
     */
    private function assertEachHasKeys(array $keys, array $entries, int $count): void
    {
        $this->assertCount($count, $entries);

        foreach ($entries as $entry) {
            $this->assertKeys($keys, $entry);
        }
    }

    /**
     * @param  array<string, mixed>  $values
     */
    private function productWithCustomModel(User $owner, array $values = []): Product
    {
        $product = Product::factory()->for($owner)->create(['width_mm' => 1880, 'depth_mm' => 1030, 'height_mm' => 820, ...$values]);
        $answer = File::json(base_path('tests/fixtures/ai/parts-list.json'));
        PartsList::store($product, CheckedParts::from($answer, 1880, 1030, 820), 'products/photo.webp');

        return $product;
    }

    /**
     * @return array<string, mixed>
     */
    private function item(): array
    {
        return [
            'id' => (string) Str::uuid(),
            'libraryModelId' => 'box',
            'x' => 1000,
            'y' => 1000,
            'rotation' => 0,
            'width' => 500,
            'depth' => 500,
            'height' => 500,
            'elevation' => 0,
            'mount' => 'floor',
            'colour' => '#336699',
            'lightOn' => true,
            'lightStrength' => 80,
            'lightColour' => 'neutral',
        ];
    }
}
