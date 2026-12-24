<?php

namespace Tests\Feature\Homes;

use App\Homes\Limits;
use App\Models\Home;
use App\Models\Product;
use App\Models\User;
use App\Models\Variant;
use Database\Seeders\LibrarySeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

class VariantsTest extends TestCase
{
    use RefreshDatabase;

    private Home $home;

    private Variant $main;

    protected function setUp(): void
    {
        parent::setUp();

        $this->home = Home::factory()->for(User::factory())->withRoom()->create();
        $this->main = $this->home->variants()->sole();
        $this->actingAs($this->home->user);
    }

    public function test_the_editor_gets_every_variant_and_opens_the_one_that_was_open_last(): void
    {
        $second = Variant::factory()->for($this->home)->create(['name' => 'Second', 'items' => [$this->item()]]);
        $changedAt = $this->home->fresh()->updated_at;

        $this->get(route('homes.show', $this->home))->assertInertia(
            fn (AssertableInertia $page) => $page
                ->component('editor/Show')
                ->has('variants', 2)
                ->where('variants.0.id', $this->main->id)
                ->where('variants.1.name', 'Second')
                ->has('variants.1.items', 1)
                ->where('openVariantId', $this->main->id),
        );

        $this->travel(1)->hours();
        $this->putJson(route('homes.variants.open', [$this->home, $second]))->assertNoContent();

        $this->get(route('homes.show', $this->home))->assertInertia(
            fn (AssertableInertia $page) => $page->where('openVariantId', $second->id),
        );
        // Looking is not a change.
        $this->assertEquals($changedAt, $this->home->fresh()->updated_at);
    }

    public function test_a_new_variant_is_empty_and_open_and_the_walls_stay(): void
    {
        $plan = $this->home->plan;

        $this->postJson(route('homes.variants.store', $this->home))
            ->assertCreated()
            ->assertJsonPath('variant.name', 'Variant 2')
            ->assertJsonPath('variant.items', [])
            ->assertJsonPath('variant.itemsVersion', 1);

        $added = $this->home->variants()->latest('id')->first();
        $this->assertSame($added?->id, $this->home->fresh()->open_variant_id);
        $this->assertSame($plan, $this->home->fresh()->plan);
        $this->assertSame(1, $this->home->fresh()->plan_version);
    }

    public function test_a_copy_has_the_same_items_with_new_ids_and_the_original_stays(): void
    {
        $items = [$this->item(['x' => 700, 'rotation' => 37.5]), $this->item(['x' => 1500])];
        $this->main->forceFill(['items' => $items, 'items_version' => 9])->save();

        $answer = $this->postJson(route('homes.variants.duplicate', [$this->home, $this->main]))
            ->assertCreated()
            ->assertJsonPath('variant.name', 'Main copy')
            ->assertJsonPath('variant.itemsVersion', 1);

        $copied = $answer->json('variant.items');
        $withoutId = fn (array $item): array => array_diff_key($item, ['id' => true]);

        $this->assertSame(array_map($withoutId, $items), array_map($withoutId, $copied));
        $this->assertCount(4, array_unique([...array_column($items, 'id'), ...array_column($copied, 'id')]));
        $this->assertSame($items, $this->main->fresh()->items);
        $this->assertSame($answer->json('variant.id'), $this->home->fresh()->open_variant_id);

        // The copy can be changed and saved, and the original does not notice.
        $this->seed(LibrarySeeder::class);
        $this->putJson(
            route('homes.variants.items.save', [$this->home, $answer->json('variant.id')]),
            ['version' => 1, 'items' => [$copied[0]]],
        )->assertOk();
        $this->assertSame($items, $this->main->fresh()->items);
    }

    public function test_a_copy_keeps_the_product_its_size_and_its_colour(): void
    {
        $this->seed(LibrarySeeder::class);
        $product = Product::factory()->for($this->home->user)->create();
        // Larger than every model, so it is a box that shows the photo.
        $box = $this->item(['width' => 6001, 'depth' => 777, 'height' => 3003, 'productId' => $product->id, 'colour' => '#1f4e8c']);
        $sofa = $this->item(['libraryModelId' => 'sofa-two-seat', 'width' => 1583, 'depth' => 901, 'height' => 821, 'productId' => $product->id, 'colour' => '#1f4e8c']);
        $custom = [...$sofa, 'id' => (string) Str::uuid(), 'modelSource' => 'custom'];
        $this->main->forceFill(['items' => [$box, $sofa, $custom]])->save();

        $copy = $this->postJson(route('homes.variants.duplicate', [$this->home, $this->main]))->assertCreated()->json('variant');

        foreach ([$box, $sofa, $custom] as $at => $item) {
            $this->assertEquals([...$item, 'id' => $copy['items'][$at]['id']], $copy['items'][$at]);
        }

        // Also after the product is deleted, the copy can be saved and copied.
        $product->delete();
        $this->putJson(
            route('homes.variants.items.save', [$this->home, $copy['id']]),
            ['version' => 1, 'items' => [[...$copy['items'][0], 'x' => 900], $copy['items'][1], $copy['items'][2]]],
        )->assertOk();
        $this->postJson(route('homes.variants.duplicate', [$this->home, $copy['id']]))
            ->assertCreated()
            ->assertJsonPath('variant.items.0.productId', $product->id)
            ->assertJsonPath('variant.items.0.width', 6001);
    }

    public function test_a_copy_knows_what_the_user_already_owns(): void
    {
        [$sofa, $chair] = Product::factory()->count(2)->for($this->home->user)->create()->pluck('id')->all();
        $this->main->forceFill(['owned' => [$sofa, $chair], 'owned_version' => 4])->save();

        $copy = $this->postJson(route('homes.variants.duplicate', [$this->home, $this->main]))
            ->assertCreated()
            ->assertJsonPath('variant.owned', [$sofa, $chair])
            ->assertJsonPath('variant.ownedVersion', 1)
            ->json('variant');

        // From now on they are apart.
        $this->putJson(route('homes.variants.owned.save', [$this->home, $copy['id']]), ['version' => 1, 'owned' => []])->assertOk();
        $this->assertSame([$sofa, $chair], $this->main->fresh()->owned);
    }

    public function test_a_lamp_in_a_copy_has_the_same_light_and_changes_on_its_own(): void
    {
        $this->seed(LibrarySeeder::class);
        $lamp = $this->item([
            'libraryModelId' => 'table-lamp-shade', 'width' => 300, 'depth' => 300, 'height' => 480,
            'lightOn' => true, 'lightStrength' => 40, 'lightColour' => 'cool',
        ]);
        $this->main->forceFill(['items' => [$lamp]])->save();

        $copy = $this->postJson(route('homes.variants.duplicate', [$this->home, $this->main]))->assertCreated()->json('variant');
        $this->assertEquals([...$lamp, 'id' => $copy['items'][0]['id']], $copy['items'][0]);

        $this->putJson(
            route('homes.variants.items.save', [$this->home, $copy['id']]),
            ['version' => 1, 'items' => [[...$copy['items'][0], 'lightOn' => false, 'lightColour' => 'warm']]],
        )->assertOk();

        $this->assertEquals([$lamp], $this->main->fresh()->items);
        $this->assertFalse(Variant::findOrFail($copy['id'])->items[0]['lightOn']);
    }

    public function test_a_dismissed_warning_stays_dismissed_in_a_copy(): void
    {
        [$bed, $desk] = [$this->item(), $this->item(['x' => 200])];
        $wall = $this->home->plan['walls'][0]['id'];
        $gone = $this->item();
        $this->main->forceFill([
            'items' => [$bed, $desk],
            'dismissals' => [
                $this->dismissal('items_overlap', [$bed, $desk]),
                $this->dismissal('item_overlaps_wall', [$desk], [$wall]),
                $this->dismissal('items_overlap', [$bed, $gone]),
                [...$this->dismissal('room_cannot_be_entered', [], [$wall]), 'state' => '1k9x2m7q3zp'],
            ],
        ])->save();

        $copy = $this->postJson(route('homes.variants.duplicate', [$this->home, $this->main]))
            ->assertCreated()->json('variant');
        [$newBed, $newDesk] = $copy['items'];

        // The places are those of the copied items, and a wall keeps its id.
        // What was about an item that is gone is left out.
        $this->assertSame([
            $this->dismissal('items_overlap', [$newBed, $newDesk]),
            $this->dismissal('item_overlaps_wall', [$newDesk], [$wall]),
            [...$this->dismissal('room_cannot_be_entered', [], [$wall]), 'state' => '1k9x2m7q3zp'],
        ], $copy['dismissals']);
        $this->assertStringNotContainsString($bed['id'], (string) json_encode($copy));
        $this->assertStringNotContainsString($desk['id'], (string) json_encode($copy));

        // The server accepts them like any other.
        $this->putJson(
            route('homes.variants.dismissals.save', [$this->home, $copy['id']]),
            ['version' => 1, 'dismissals' => [$copy['dismissals'][0]]],
        )->assertOk()->assertExactJson(['version' => 2]);
    }

    public function test_copies_get_names_of_their_own_that_are_not_too_long(): void
    {
        $long = Variant::factory()->for($this->home)->create(['name' => str_repeat('ä', 100)]);
        $duplicate = fn (Variant $variant) => $this->postJson(route('homes.variants.duplicate', [$this->home, $variant]))
            ->assertCreated()->json('variant.name');

        $this->assertSame('Main copy', $duplicate($this->main));
        $this->assertSame('Main copy 2', $duplicate($this->main));
        $this->assertSame(str_repeat('ä', 95).' copy', $duplicate($long));
        $this->assertSame(str_repeat('ä', 93).' copy 2', $duplicate($long));
    }

    public function test_a_variant_can_be_renamed_with_a_name_of_at_most_100_characters(): void
    {
        $url = route('homes.variants.update', [$this->home, $this->main]);

        $this->patchJson($url, ['name' => ' Bed by the window ', 'items' => [1]])
            ->assertOk()
            ->assertExactJson(['name' => 'Bed by the window']);

        foreach (['', '   ', str_repeat('a', 101)] as $name) {
            $this->patchJson($url, ['name' => $name])->assertJsonValidationErrors('name');
        }

        $this->assertSame('Bed by the window', $this->main->fresh()->name);
        $this->assertSame([], $this->main->fresh()->items);
    }

    public function test_a_variant_can_be_deleted_but_not_the_last_one(): void
    {
        $second = Variant::factory()->for($this->home)->create();
        $this->home->rememberOpenVariant($second);

        $this->deleteJson(route('homes.variants.destroy', [$this->home, $second]))->assertNoContent();
        $this->assertModelMissing($second);

        // The home opens although the variant that was open last is gone.
        $this->get(route('homes.show', $this->home))->assertInertia(
            fn (AssertableInertia $page) => $page->where('openVariantId', $this->main->id),
        );

        $this->deleteJson(route('homes.variants.destroy', [$this->home, $this->main]))
            ->assertConflict()
            ->assertJsonPath('message', __('variants.last'));
        $this->assertModelExists($this->main);
        // A variant of another home does not count.
        $this->assertGreaterThan(0, Home::factory()->for($this->home->user)->create()->variants()->count());
        $this->deleteJson(route('homes.variants.destroy', [$this->home, $this->main]))->assertConflict();
    }

    public function test_a_home_has_a_limited_number_of_variants(): void
    {
        $most = Limits::count('variants');
        Variant::factory()->count($most - 2)->for($this->home)->create();

        $this->postJson(route('homes.variants.store', $this->home))->assertCreated();
        $this->postJson(route('homes.variants.store', $this->home))
            ->assertConflict()
            ->assertJsonPath('message', __('variants.too_many', ['count' => $most]));
        $this->postJson(route('homes.variants.duplicate', [$this->home, $this->main]))->assertConflict();
        $this->assertSame($most, $this->home->variants()->count());
    }

    public function test_another_user_can_neither_see_nor_change_a_variant(): void
    {
        $other = User::factory()->create();
        $own = Home::factory()->for($other)->create();
        $this->actingAs($other);

        $this->get(route('homes.show', $this->home))->assertNotFound();

        // Neither directly nor through a home of their own.
        foreach ([$this->home, $own] as $home) {
            $this->patchJson(route('homes.variants.update', [$home, $this->main]), ['name' => 'Taken'])->assertNotFound();
            $this->postJson(route('homes.variants.duplicate', [$home, $this->main]))->assertNotFound();
            $this->putJson(route('homes.variants.open', [$home, $this->main]))->assertNotFound();
            $this->deleteJson(route('homes.variants.destroy', [$home, $this->main]))->assertNotFound();
        }

        $this->postJson(route('homes.variants.store', $this->home))->assertNotFound();

        auth()->logout();
        $this->postJson(route('homes.variants.store', $this->home))->assertUnauthorized();
        $this->postJson(route('homes.variants.duplicate', [$this->home, $this->main]))->assertUnauthorized();

        $this->assertSame('Main', $this->main->fresh()->name);
        $this->assertSame(1, $this->home->variants()->count());
        $this->assertSame(1, $own->variants()->count());
        $this->assertNull($this->home->fresh()->open_variant_id);
    }

    /**
     * @param  array<string, mixed>  $change
     * @return array<string, mixed>
     */
    private function item(array $change = []): array
    {
        return [
            'id' => (string) Str::uuid(),
            'libraryModelId' => 'box',
            'x' => 100,
            'y' => 100,
            'rotation' => 0,
            'width' => 500,
            'depth' => 500,
            'height' => 500,
            'elevation' => 0,
            'mount' => 'floor',
            ...$change,
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $items
     * @param  list<string>  $others
     * @return array<string, mixed>
     */
    private function dismissal(string $kind, array $items, array $others = []): array
    {
        return [
            'kind' => $kind,
            'ids' => [...array_column($items, 'id'), ...$others],
            'places' => array_map(fn (array $item): array => array_diff_key(
                $item,
                ['libraryModelId' => true, 'mount' => true],
            ), $items),
        ];
    }
}
