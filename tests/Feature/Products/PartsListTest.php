<?php

namespace Tests\Feature\Products;

use App\Ai\AiFailure;
use App\Ai\AiProvider;
use App\Ai\FakeProvider;
use App\Models\AiCall;
use App\Models\Home;
use App\Models\LibraryModel;
use App\Models\PartsList;
use App\Models\Product;
use App\Models\User;
use Database\Seeders\LibrarySeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class PartsListTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    private Product $product;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake();
        config(['ai.provider' => 'fake']);
        $this->actingAs($this->user = User::factory()->create());
        $this->product = $this->product($this->user);
    }

    public function test_a_product_gets_a_custom_model_from_its_photo(): void
    {
        $this->ask()->assertJsonPath('status', AiCall::DONE);
        $model = $this->build()->assertOk()->json('product.customModel');

        $this->assertSame(['parts', 'outline', 'top', 'isOfPhoto'], array_keys($model));
        $this->assertCount(34, $model['parts']);
        $this->assertTrue($model['isOfPhoto']);
        $this->assertSame(['shape', 'size', 'position', 'rotation', 'color', 'radius', 'points'], array_keys($model['parts'][0]));

        $list = PartsList::query()->sole();
        $this->assertSame([$this->product->id, 1], [$list->product_id, $list->version]);

        $asked = $this->ai()->asked[0];
        $this->assertSame(['parts-list', 'Synthetic sofa'], [$asked->purpose, $asked->material]);
        $this->assertStringContainsString('1880 mm wide, 1030 mm deep, 820 mm high', $asked->prompt);
        // Somebody else wrote the name, so it is no part of the instructions.
        $this->assertStringNotContainsString('Synthetic', $asked->prompt);
        $this->assertSame([1024, 512], [$asked->image?->width, $asked->image?->height]);
    }

    public function test_the_same_product_is_asked_about_once(): void
    {
        $this->ask();
        $this->build();
        $this->ask()->assertJsonPath('status', AiCall::DONE);
        $this->build()->assertOk();

        $this->assertCount(1, $this->ai()->asked);
        $this->assertSame(1, PartsList::query()->sole()->version);

        $home = Home::factory()->for($this->user)->create();
        $this->get(route('homes.show', $home))->assertInertia(fn ($page) => $page
            ->where('products.0.customModel.isOfPhoto', true)
            ->has('products.0.customModel.parts', 34));
        $this->assertCount(1, $this->ai()->asked);
    }

    public function test_the_user_can_ask_again(): void
    {
        $this->ask();
        $this->build();
        $this->ai()->answer('parts-list', ['parts' => [$this->part()]]);

        $this->ask(again: true)->assertJsonPath('status', AiCall::DONE);
        $this->build()->assertJsonCount(1, 'product.customModel.parts');

        $this->assertCount(2, $this->ai()->asked);
        $this->assertSame(2, PartsList::query()->sole()->version);
    }

    public function test_an_answer_with_the_wrong_shape_is_refused(): void
    {
        $answers = [
            'malformed' => ['parts' => 'many'],
            'too many parts' => ['parts' => array_fill(0, 80, $this->part())],
            'unknown shape' => ['parts' => [$this->part(['shape' => 'constructor'])]],
        ];

        foreach ($answers as $name => $answer) {
            $this->ai()->answer('parts-list', $answer);

            $this->ask(again: true)->assertJsonPath('failure', AiFailure::WrongShape->value)->assertJsonPath('answer', null);
            $this->build()->assertUnprocessable();
            $this->assertDatabaseEmpty('parts_lists');
            $this->assertNull($this->product->refresh()->forEditor()['customModel'], $name);
        }

        // Pressing the button once more does not cost another call by itself.
        $this->ask()->assertJsonPath('failure', AiFailure::WrongShape->value);
        $this->assertCount(3, $this->ai()->asked);
    }

    public function test_a_part_outside_the_product_is_refused(): void
    {
        $this->ai()->answer('parts-list', ['parts' => [$this->part(), $this->part(['position' => [1500, 410, 515]])]]);

        $this->ask()->assertJsonPath('status', AiCall::DONE);
        $this->build()->assertUnprocessable()->assertJsonPath('message', __('custom_model.refused'));
        $this->assertDatabaseEmpty('parts_lists');
    }

    public function test_a_refused_answer_leaves_the_model_that_was_there(): void
    {
        $this->ask();
        $this->build();
        $this->ai()->answer('parts-list', ['parts' => [$this->part(['position' => [1500, 410, 515]])]]);
        $this->ask(again: true);

        $this->build()->assertUnprocessable();
        $this->assertCount(34, PartsList::query()->sole()->parts);
    }

    public function test_nothing_is_asked_without_a_photo(): void
    {
        $this->product->forceFill(['image_path' => null])->save();
        $this->ask(expects: 422)->assertJsonPath('message', __('custom_model.needs_photo'));

        // The file is gone.
        $this->product->forceFill(['image_path' => 'products/gone.webp'])->save();
        $this->ask(expects: 422);
        $this->build()->assertUnprocessable();

        $this->assertDatabaseEmpty('ai_calls');
    }

    public function test_an_answer_for_another_size_is_not_used(): void
    {
        $this->ask();
        $this->product->forceFill(['height_mm' => 1500])->save();

        $this->build()->assertUnprocessable()->assertJsonPath('message', __('custom_model.product_changed'));
        $this->assertDatabaseEmpty('parts_lists');
    }

    public function test_a_new_photo_is_noticed(): void
    {
        $this->ask();
        $this->build();
        $this->product->forceFill(['image_path' => $this->photo($this->user, 'new', 3)])->save();

        $this->assertFalse($this->product->refresh()->forEditor()['customModel']['isOfPhoto']);
    }

    public function test_again_is_yes_or_no(): void
    {
        $this->postJson(route('products.parts-list.ask', $this->product), ['again' => 'please'])->assertUnprocessable();
        $this->assertDatabaseEmpty('ai_calls');
    }

    public function test_another_user_can_neither_read_nor_build_it(): void
    {
        $call = $this->ask()->json('id');
        $this->build();
        $other = User::factory()->create();
        $this->actingAs($other);

        $this->postJson(route('products.parts-list.ask', $this->product))->assertNotFound();
        $this->postJson(route('products.parts-list.ask', $this->product), ['again' => true])->assertNotFound();
        $this->build()->assertNotFound();
        $this->getJson(route('ai.calls.show', $call))->assertNotFound();
        $this->get(route('homes.show', Home::factory()->for($other)->create()))
            ->assertInertia(fn ($page) => $page->has('products', 0));

        // The same photo and sizes are a question of their own.
        $this->product = $this->product($other);
        $this->build()->assertUnprocessable();
        $this->ask();
        $this->assertCount(2, $this->ai()->asked);

        auth()->logout();
        $this->postJson(route('products.parts-list.ask', $this->product))->assertUnauthorized();
        $this->build()->assertUnauthorized();
    }

    public function test_an_item_shows_only_the_custom_model_of_its_own_product(): void
    {
        $this->seed(LibrarySeeder::class);
        $home = Home::factory()->for($this->user)->create();
        $item = $this->item(['productId' => $this->product->id, 'modelSource' => 'custom']);

        $this->saveItems($home, [$item])->assertJsonValidationErrors(['items.0.modelSource' => __('homes.invalid_custom_model')]);

        $this->ask();
        $this->build();
        $this->saveItems($home, [$item])->assertOk();
        $this->assertSame('custom', $home->refresh()->openVariant()->items[0]['modelSource']);

        $version = $home->refresh()->openVariant()->items_version;
        $without = $this->item(['modelSource' => 'custom']);
        $this->saveItems($home, [$without], $version)->assertJsonValidationErrors('items.0.modelSource');
        $this->saveItems($home, [[...$item, 'modelSource' => 'library']], $version)->assertJsonValidationErrors('items.0.modelSource');

        // Another user has a product with a custom model too.
        $other = User::factory()->create();
        $this->actingAs($other);
        $this->saveItems(Home::factory()->for($other)->create(), [$item])->assertJsonValidationErrors('items.0.productId');
    }

    public function test_a_deleted_product_takes_its_custom_model_along(): void
    {
        $this->seed(LibrarySeeder::class);
        $this->ask();
        $this->build();
        $home = Home::factory()->for($this->user)->create();
        $item = $this->item(['productId' => $this->product->id, 'modelSource' => 'custom']);
        $this->saveItems($home, [$item])->assertOk();

        $this->deleteJson(route('products.destroy', $this->product))->assertNoContent();

        $this->assertDatabaseEmpty('parts_lists');
        // The item stays, and its home can still be saved.
        $this->saveItems($home, [[...$item, 'x' => 5]], $home->refresh()->openVariant()->items_version)->assertOk();
    }

    /**
     * @param  array<string, mixed>  $change
     * @return array<string, mixed>
     */
    private function item(array $change): array
    {
        $model = LibraryModel::query()->findOrFail('box');

        return [
            'id' => (string) Str::uuid(), 'libraryModelId' => $model->id, 'x' => 0, 'y' => 0, 'rotation' => 0,
            'width' => 1880, 'depth' => 1030, 'height' => 820, 'elevation' => 0, 'mount' => 'floor', ...$change,
        ];
    }

    /**
     * @param  list<array<string, mixed>>  $items
     */
    private function saveItems(Home $home, array $items, ?int $version = null): TestResponse
    {
        $variant = $home->refresh()->openVariant();

        return $this->putJson(route('homes.variants.items.save', [$home, $variant]), [
            'items' => $items,
            'version' => $version ?? $variant->items_version,
        ]);
    }

    /**
     * A box that fills the product.
     *
     * @param  array<string, mixed>  $change
     * @return array<string, mixed>
     */
    private function part(array $change = []): array
    {
        return [
            'name' => 'body', 'shape' => 'box', 'size' => [1880, 820, 1030], 'position' => [940, 410, 515],
            'rotation' => [0, 0, 0], 'color' => '#808080', 'radius' => 0, 'points' => [], ...$change,
        ];
    }

    /** The sizes are those of the recorded answer in `tests/fixtures/ai/parts-list.json`. */
    private function product(User $user): Product
    {
        return Product::factory()->for($user)->create([
            'width_mm' => 1880, 'depth_mm' => 1030, 'height_mm' => 820, 'image_path' => $this->photo($user, 'photo', 200),
        ]);
    }

    private function photo(User $user, string $name, int $shade): string
    {
        $image = imagecreatetruecolor(1200, 600);
        imagefill($image, 0, 0, (int) imagecolorallocate($image, $shade, 90, 90));
        ob_start();
        imagewebp($image);
        $path = Product::photoFolder($user->id)."/{$name}.webp";
        Storage::put($path, (string) ob_get_clean());

        return $path;
    }

    private function ai(): FakeProvider
    {
        $provider = app(AiProvider::class);
        $this->assertInstanceOf(FakeProvider::class, $provider);

        return $provider;
    }

    /** Press the button, and look at the call once it is over. */
    private function ask(bool $again = false, int $expects = 200): TestResponse
    {
        $reply = $this->postJson(route('products.parts-list.ask', $this->product), ['again' => $again])->assertStatus($expects);

        return $expects === 200 ? $this->getJson(route('ai.calls.show', $reply->json('id'))) : $reply;
    }

    private function build(): TestResponse
    {
        return $this->putJson(route('products.parts-list.build', $this->product));
    }
}
