<?php

namespace Tests\Feature\Products;

use App\Ai\AiFailure;
use App\Ai\AiProvider;
use App\Ai\FakeProvider;
use App\Models\AiCall;
use App\Models\Product;
use App\Models\User;
use App\Products\Fetch\HostResolver;
use App\Products\Fetch\Transport;
use App\Products\ProductPhoto;
use App\Products\SizeQuestion;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\HttpFoundation\Response;
use Tests\TestCase;

class ProductTest extends TestCase
{
    use RefreshDatabase;

    private const string URL = 'https://shop.example/structured';

    private const array TYPED = [
        'name' => 'Old armoire', 'price' => 15050, 'currency' => 'EUR', 'width' => 1200, 'depth' => 600, 'height' => 2100,
    ];

    private FakeShop $shop;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake();
        $this->shop = new FakeShop;
        $this->shop->photo();

        foreach (['structured', 'tags', 'text', 'no-size', 'robot-check'] as $page) {
            $this->shop->page("https://shop.example/{$page}", $page);
        }

        $this->app->instance(HostResolver::class, $this->shop);
        $this->app->instance(Transport::class, $this->shop);
        $this->actingAs($this->user = User::factory()->create());
    }

    public function test_a_page_is_read_confirmed_and_stored(): void
    {
        $this->freezeSecond();
        $reading = $this->read(self::URL)->assertJsonPath('status', 'read')->json('reading');

        $this->assertSame(
            ['Harbour 3-seat sofa & cushions', 129990, 'EUR', 2150, 925, 830, 'Ocean blue', 'Furniture > Sofas'],
            [$reading['name'], $reading['price'], $reading['currency'], $reading['width'], $reading['depth'], $reading['height'], $reading['colour'], $reading['category']],
        );
        $this->assertStringStartsWith('data:image/webp;base64,', $reading['photoUrl']);
        $this->assertDatabaseEmpty('products');

        $saved = $this->save($this->valuesOf($reading))->assertOk()->json('product');
        $product = Product::query()->sole();

        $this->assertSame($this->user->id, $product->user_id);
        $this->assertSame([self::URL, 129990, 'EUR', 2150, 925, 830], [$product->url, $product->price, $product->currency, $product->width_mm, $product->depth_mm, $product->height_mm]);
        $this->assertEquals(array_fill_keys(['name', 'price', 'width', 'depth', 'height', 'colour', 'category', 'photo'], 'structured'), $product->source);
        $this->assertTrue($product->fetched_at?->equalTo(now()));
        $this->assertSame($product->id, $saved['id']);

        $photo = $this->get($saved['photoUrl'])->assertOk()->assertHeader('Content-Type', 'image/webp')->streamedContent();
        $this->assertSame([800, 600], array_slice((array) getimagesizefromstring($photo), 0, 2));
        $this->assertDatabaseEmpty('ai_calls');
    }

    public function test_the_same_address_is_not_fetched_again_until_the_user_asks(): void
    {
        $this->read(self::URL)->assertJsonPath('status', 'read');
        $this->assertCount(2, $this->shop->requests, 'the page and its photo');

        // Not saved yet.
        $reading = $this->read('SHOP.example/structured#photos')->assertJsonPath('status', 'read')->json('reading');
        $id = $this->save($this->valuesOf($reading))->json('product.id');

        $this->read(self::URL)->assertJsonPath('status', 'stored')->assertJsonPath('product.id', $id);
        $this->assertCount(2, $this->shop->requests);

        $this->read(self::URL, again: true)->assertJsonPath('status', 'read');
        $this->assertCount(4, $this->shop->requests);
    }

    public function test_reading_again_updates_the_product_and_keeps_what_the_user_typed(): void
    {
        $url = 'https://shop.example/no-size';
        $values = [...$this->valuesOf($this->read($url)->json('reading')), 'width' => 400, 'depth' => 400, 'height' => 1700];
        $product = $this->save($values)->json('product');
        $this->assertSame(['typed', 'structured'], [$product['sources']['width'], $product['sources']['price']]);
        $oldPhoto = Product::query()->sole()->image_path;

        $this->travel(3)->days();
        $cheaper = preg_replace('/"price":\s*89\b/', '"price": 79.5', (string) file_get_contents(base_path('tests/fixtures/products/no-size.html')), -1, $count);
        $this->assertSame(1, $count, 'the page has a new price');
        $this->shop->html($url, (string) $cheaper);
        $reading = $this->read($url, again: true)->assertJsonPath('reading.price', 7950)->json('reading');
        $this->assertSame(8900, Product::query()->sole()->price, 'nothing changes before the user confirms');

        $this->putJson(route('products.update', $product['id']), [...$values, 'price' => $reading['price'], 'isReadAgain' => true])->assertOk();

        $stored = Product::query()->sole();
        $this->assertSame([7950, 1700], [$stored->price, $stored->height_mm]);
        $this->assertSame(['typed', 'structured'], [$stored->source['height'], $stored->source['price']]);
        $this->assertTrue($stored->fetched_at?->isToday());
        Storage::assertMissing((string) $oldPhoto);
        Storage::assertExists((string) $stored->image_path);
    }

    public function test_only_the_price_is_corrected_and_marked_as_typed(): void
    {
        $product = $this->save($this->valuesOf($this->read(self::URL)->json('reading')))->json('product');
        $this->travel(3)->days();

        $changed = $this->savePrice($product['id'], 99900, 'USD')->assertOk()->json('product');
        $this->assertEquals([...$product, 'price' => 99900, 'currency' => 'USD', 'sources' => [...$product['sources'], 'price' => 'typed']], $changed);

        // The same once more changes nothing, and without a price it is unknown.
        $this->assertEquals($changed, $this->savePrice($product['id'], 99900, 'USD')->json('product'));
        $without = $this->savePrice($product['id'], null, null)->assertOk()->json('product');
        $this->assertSame([null, null, false], [$without['price'], $without['currency'], isset($without['sources']['price'])]);
        $this->assertCount(2, $this->shop->requests, 'the page and its photo, once');
    }

    public function test_the_price_can_be_read_again_without_changing_anything_else(): void
    {
        $product = $this->save([...$this->valuesOf($this->read(self::URL)->json('reading')), 'name' => 'My sofa', 'price' => 99900])->json('product');
        $this->assertSame('typed', $product['sources']['price']);
        $this->travel(3)->days();
        $this->freezeSecond();

        // Reading alone does not touch the price the user typed.
        $reading = $this->read(self::URL, again: true)->assertJsonPath('reading.price', 129990)->json('reading');
        $this->assertSame(99900, Product::query()->sole()->price);

        // Another price than that of the page does not get its date.
        $kept = $this->savePrice($product['id'], 88800, 'EUR', isReadAgain: true)->json('product');
        $this->assertSame(['typed', $product['readAt']], [$kept['sources']['price'], $kept['readAt']]);

        $changed = $this->savePrice($product['id'], $reading['price'], $reading['currency'], isReadAgain: true)->json('product');
        $this->assertSame([129990, 'EUR', 'structured', 'My sofa', 'typed'], [$changed['price'], $changed['currency'], $changed['sources']['price'], $changed['name'], $changed['sources']['name']]);
        $this->assertSame($product['photoUrl'], $changed['photoUrl']);
        $this->assertTrue(Product::query()->sole()->fetched_at?->equalTo(now()));
    }

    public function test_a_wrong_price_and_one_of_another_user_are_refused(): void
    {
        $product = Product::factory()->for($this->user)->create();

        foreach ([[0, 'EUR'], [-1, 'EUR'], [12.5, 'EUR'], ['12,50', 'EUR'], [100_000_000_000, 'EUR'], [100, null]] as [$price, $currency]) {
            $this->savePrice($product->id, $price, $currency)->assertUnprocessable();
        }

        $this->savePrice($product->id, 100, 'XXX')->assertJsonValidationErrors('currency');
        $this->savePrice($product->id, null, 'EUR')->assertJsonValidationErrors('price');

        $this->actingAs(User::factory()->create());
        $this->savePrice($product->id, 100, 'EUR')->assertNotFound();
        $this->savePrice($product->id + 1, 100, 'EUR')->assertNotFound();
        $this->assertSame(49900, $product->fresh()?->price);
    }

    /**
     * @return TestResponse<Response>
     */
    private function savePrice(int $id, mixed $price, ?string $currency, bool $isReadAgain = false): TestResponse
    {
        return $this->putJson(route('products.price.update', $id), ['price' => $price, 'currency' => $currency, 'isReadAgain' => $isReadAgain]);
    }

    public function test_a_corrected_value_is_marked_as_typed(): void
    {
        $values = $this->valuesOf($this->read(self::URL)->json('reading'));
        $product = $this->save([...$values, 'price' => 99900, 'width' => 2200, 'colour' => null])->json('product');

        $this->assertSame(['typed', 'typed', 'structured'], [$product['sources']['price'], $product['sources']['width'], $product['sources']['depth']]);
        $this->assertArrayNotHasKey('colour', $product['sources']);

        // A change by hand later leaves the date and the other sources alone.
        $this->travel(1)->days();
        $changed = $this->putJson(route('products.update', $product['id']), [...$values, 'price' => 99900, 'width' => 2200, 'name' => 'My sofa', 'colour' => null])->json('product');
        $this->assertSame(['typed', 'structured', $product['readAt'], $product['photoUrl']], [$changed['sources']['name'], $changed['sources']['depth'], $changed['readAt'], $changed['photoUrl']]);
    }

    public function test_sizes_that_the_user_assigned_come_from_the_text(): void
    {
        $reading = $this->read('https://shop.example/text')
            ->assertJsonPath('reading.width', null)
            ->assertJsonPath('reading.assign', ['axes' => ['width', 'depth', 'height'], 'sizes' => [2000, 900, 800]])
            ->json('reading');

        $product = $this->save([...$this->valuesOf($reading), 'width' => 2000, 'depth' => 900, 'height' => 750])->json('product');

        $this->assertSame(['text', 'text', 'typed'], [$product['sources']['width'], $product['sources']['depth'], $product['sources']['height']]);
    }

    public function test_a_page_with_only_tags_is_read(): void
    {
        $this->read('https://shop.example/tags')
            ->assertJsonPath('reading.name', 'Fjord armchair')->assertJsonPath('reading.price', 34900)
            ->assertJsonPath('reading.width', 780)->assertJsonPath('reading.sources.photo', 'tags');
    }

    public function test_a_product_cannot_be_saved_without_a_size(): void
    {
        $reading = $this->read('https://shop.example/no-size')->assertJsonPath('reading.width', null)->json('reading');

        $this->save($this->valuesOf($reading))->assertJsonValidationErrors(['width', 'depth', 'height']);
        $this->assertDatabaseEmpty('products');
    }

    #[DataProvider('unreadable')]
    public function test_a_page_that_cannot_be_read_has_a_reason(string $url, string $reason): void
    {
        $this->shop->status('https://shop.example/blocked', 403);
        $this->shop->redirect('https://shop.example/to-private', 'http://10.0.0.1/admin');

        $this->read($url)->assertOk()->assertExactJson(['status' => 'failed', 'reason' => $reason]);
        $this->assertArrayHasKey("product.failed_{$reason}", File::json(base_path('lang/en.json')));
    }

    /**
     * @return list<array{string, string}>
     */
    public static function unreadable(): array
    {
        return [
            ['http://localhost.', 'unknown_host'],
            ['http://127.0.0.1', 'unsafe_address'],
            ['http://169.254.169.254', 'unsafe_address'],
            ['file:///etc/passwd', 'invalid_address'],
            ['https://shop.example/to-private', 'unsafe_address'],
            ['https://shop.example/blocked', 'refused'],
            ['https://shop.example/gone', 'not_found'],
            ['https://shop.example/robot-check', 'nothing_found'],
        ];
    }

    #[DataProvider('photosThatFail')]
    public function test_a_photo_that_cannot_be_copied_is_left_out(string $link, bool $isRequested): void
    {
        $this->shop->html('https://shop.example/files/page', '<h1>No picture</h1>');
        $this->shop->redirect('https://shop.example/files/moved', 'http://169.254.169.254/latest/meta-data/');
        $this->shop->hosts['inside.example'] = ['192.168.1.1'];
        $this->shop->html('https://shop.example/sofa', "<meta property=\"og:title\" content=\"Sofa\"><meta property=\"og:image\" content=\"{$link}\">");

        $reading = $this->read('https://shop.example/sofa')->assertJsonPath('status', 'read')->json('reading');

        $this->assertSame([null, ['photo_failed'], ['name' => 'tags']], [$reading['photoUrl'], $reading['notes'], $reading['sources']]);
        $this->assertCount($isRequested ? 2 : 1, $this->shop->requests);
    }

    /**
     * @return array<string, array{string, bool}>
     */
    public static function photosThatFail(): array
    {
        return [
            'loopback' => ['http://127.0.0.1/a.png', false],
            'metadata' => ['//169.254.169.254/a.png', false],
            'a host name inside' => ['https://inside.example/a.png', false],
            'a file' => ['file:///etc/passwd', false],
            'data' => ['data:image/png;base64,AAAA', false],
            'a redirect inside' => ['/files/moved', true],
            'no picture' => ['/files/page', true],
            'not there' => ['/files/gone', true],
        ];
    }

    public function test_a_user_can_fetch_only_so_many_pages_in_a_minute(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->read("https://shop.example/gone-{$i}")->assertJsonPath('reason', 'not_found');
        }

        $this->read(self::URL)->assertExactJson(['status' => 'failed', 'reason' => 'too_many']);
        $this->assertCount(10, $this->shop->requests);

        $this->actingAs(User::factory()->create());
        $this->read(self::URL)->assertJsonPath('status', 'read');

        $this->actingAs($this->user)->travel(61)->seconds();
        $this->read(self::URL)->assertJsonPath('status', 'read');
    }

    public function test_a_product_can_be_typed_by_hand_with_a_photo(): void
    {
        $file = UploadedFile::fake()->createWithContent('photo.png', FakeShop::picture());
        $product = $this->save([...self::TYPED, 'photo' => $file])->assertOk()->json('product');

        $this->assertNull($product['url']);
        $this->assertNull($product['readAt']);
        $this->assertEquals(array_fill_keys(['name', 'price', 'width', 'depth', 'height', 'photo'], 'typed'), $product['sources']);
        $this->get($product['photoUrl'])->assertOk();

        // The photo can be taken away, and so can the price.
        $changed = $this->putJson(route('products.update', $product['id']), [...self::TYPED, 'price' => null, 'currency' => null, 'withoutPhoto' => true])->assertOk()->json('product');
        $this->assertSame([null, null, null], [$changed['photoUrl'], $changed['price'], $changed['currency']]);
        $this->assertSame([], Storage::allFiles());
    }

    public function test_the_address_of_a_shop_that_refused_is_kept(): void
    {
        $url = 'https://blocked.example/armoire';
        $id = $this->save([...self::TYPED, 'url' => $url])->json('product.id');

        $this->read($url)->assertJsonPath('status', 'stored')->assertJsonPath('product.id', $id);
        $this->assertSame([], $this->shop->requests);

        // Saving the address once more changes the product and adds none.
        $this->save([...self::TYPED, 'url' => $url, 'name' => 'Armoire'])->assertJsonPath('product.id', $id);
        $this->assertSame('Armoire', Product::query()->sole()->name);
    }

    /**
     * @param  array<string, mixed>  $change
     */
    #[DataProvider('invalidValues')]
    public function test_a_value_that_is_not_allowed_stores_nothing(array $change, string $field): void
    {
        $this->save([...self::TYPED, ...$change])->assertUnprocessable()->assertJsonValidationErrorFor($field);
        $this->assertDatabaseEmpty('products');
    }

    /**
     * @return array<string, array{array<string, mixed>, string}>
     */
    public static function invalidValues(): array
    {
        return [
            'no name' => [['name' => ' '], 'name'],
            'long name' => [['name' => str_repeat('a', 201)], 'name'],
            'no width' => [['width' => null], 'width'],
            'no size' => [['depth' => 0], 'depth'],
            'too high' => [['height' => 20001], 'height'],
            'not whole' => [['width' => 10.5], 'width'],
            'no currency' => [['currency' => null], 'currency'],
            'no price' => [['price' => null], 'price'],
            'free' => [['price' => 0], 'price'],
            'unknown currency' => [['currency' => 'XXX'], 'currency'],
            'address of a script' => [['url' => 'javascript:alert(1)'], 'url'],
            'photo that is none' => [['photo' => UploadedFile::fake()->createWithContent('a.png', '<?php echo 1;')], 'photo'],
        ];
    }

    public function test_the_stored_photo_is_small_and_has_no_metadata(): void
    {
        $picture = imagecreatetruecolor(3000, 1000);
        ob_start();
        imagejpeg($picture);
        $jpeg = (string) ob_get_clean();

        // Held upright, with a note, in the form that cameras use.
        $exif = "Exif\0\0MM\0*\0\0\0\x08\0\x02"."\x01\x12\0\x03\0\0\0\x01\0\x06\0\0"."\x01\x0E\0\x02\0\0\0\x09\0\0\0\x26"."\0\0\0\0".'HomeGps1'."\0";
        $jpeg = substr($jpeg, 0, 2)."\xFF\xE1".pack('n', strlen($exif) + 2).$exif.substr($jpeg, 2);
        $this->assertStringContainsString('HomeGps1', $jpeg);

        $copy = (string) ProductPhoto::copy($jpeg.'<script>');
        $info = (array) getimagesizefromstring($copy);

        $this->assertStringNotContainsString('HomeGps1', $copy);
        $this->assertStringNotContainsString('<script>', $copy);
        $this->assertSame(IMAGETYPE_WEBP, $info[2]);
        $this->assertSame(function_exists('exif_read_data') ? [267, 800] : [800, 267], [$info[0], $info[1]]);
    }

    public function test_a_file_that_is_no_picture_or_too_large_is_refused(): void
    {
        $header = fn (int $side): string => "\x89PNG\r\n\x1a\n".pack('N', 13).'IHDR'.pack('NN', $side, $side)."\x08\x02\0\0\0".pack('N', crc32('IHDR'.pack('NN', $side, $side)."\x08\x02\0\0\0"));

        $this->assertNull(ProductPhoto::copy(''));
        $this->assertNull(ProductPhoto::copy('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'));
        $this->assertNull(ProductPhoto::copy($header(50000)));
        $this->assertNull(ProductPhoto::copy($header(100)));
    }

    public function test_a_user_reaches_only_their_own_products(): void
    {
        $foreign = Product::factory()->readFrom(self::URL)->create(['image_path' => 'products/9/a.webp']);
        Storage::put('products/9/a.webp', 'x');
        $before = $foreign->fresh()?->getAttributes();

        $this->get(route('products.photo', $foreign))->assertNotFound();
        $this->putJson(route('products.update', $foreign), self::TYPED)->assertNotFound();
        $this->deleteJson(route('products.destroy', $foreign))->assertNotFound();

        // The same address is a product of their own.
        $this->read(self::URL)->assertJsonPath('status', 'read');
        $this->save([...self::TYPED, 'url' => self::URL, 'user_id' => $foreign->user_id, 'id' => $foreign->id])->assertOk();
        $this->assertCount(1, $this->user->products);
        $this->assertSame($before, $foreign->fresh()?->getAttributes());

        // What one user has read is not there for another.
        $this->actingAs($foreign->user);
        $this->postJson(route('products.find-size'), ['url' => self::URL])->assertUnprocessable();
        $this->get(route('products.photo', $foreign))->assertOk();
    }

    public function test_a_guest_reaches_nothing(): void
    {
        $product = Product::factory()->create();
        $this->app['auth']->forgetGuards();

        $this->read(self::URL)->assertUnauthorized();
        $this->save(self::TYPED)->assertUnauthorized();
        $this->postJson(route('products.find-size'), ['url' => self::URL])->assertUnauthorized();
        $this->putJson(route('products.update', $product), self::TYPED)->assertUnauthorized();
        $this->deleteJson(route('products.destroy', $product))->assertUnauthorized();
        $this->getJson(route('products.photo', $product))->assertUnauthorized();
        $this->assertSame([], $this->shop->requests);
    }

    public function test_a_deleted_product_or_user_leaves_no_photo(): void
    {
        $photo = fn (): UploadedFile => UploadedFile::fake()->createWithContent('a.png', FakeShop::picture());
        $id = $this->save([...self::TYPED, 'photo' => $photo()])->json('product.id');
        $this->deleteJson(route('products.destroy', $id))->assertNoContent();
        $this->assertSame([], Storage::allFiles());

        $this->save([...self::TYPED, 'photo' => $photo()]);
        $this->assertCount(1, Storage::allFiles());
        $this->user->delete();
        $this->assertSame([], Storage::allFiles());
        $this->assertDatabaseEmpty('products');
    }

    public function test_the_ai_finds_a_size_once_and_only_when_asked(): void
    {
        $url = 'https://shop.example/no-size';
        $reading = $this->read($url)->json('reading');
        $this->assertSame([], $this->ai()->asked);

        $answer = $this->findSize($url)->json('answer');
        $this->assertSame(['width' => 400, 'depth' => 400, 'height' => 1700, 'category' => 'floor-lamp'], $answer);
        $this->findSize($url)->assertJsonPath('answer', $answer);

        $this->assertCount(1, $this->ai()->asked);
        $this->assertSame(1, AiCall::query()->count());
        $this->assertStringContainsString('dinner plate', $this->ai()->asked[0]->material);
        $this->assertStringNotContainsString('dinner plate', $this->ai()->asked[0]->prompt);
        $this->assertDatabaseEmpty('products');

        // The user corrects the height before saving.
        $this->save([...$this->valuesOf($reading), 'width' => 400, 'depth' => 400, 'height' => 1690]);
        $product = Product::query()->sole();
        $this->assertSame(['ai', 'ai', 'typed', 'floor-lamp'], [$product->source['width'], $product->source['depth'], $product->source['height'], $product->ai_category]);
    }

    public function test_a_failed_ai_call_changes_nothing(): void
    {
        $url = 'https://shop.example/no-size';
        $reading = $this->read($url)->json('reading');
        $this->ai()->answer('product-size', AiFailure::Tool);

        $this->findSize($url)->assertJsonPath('status', 'failed')->assertJsonPath('answer', null);
        $this->read($url)->assertJsonPath('reading.width', null);

        $this->save([...$this->valuesOf($reading), 'width' => 400, 'depth' => 400, 'height' => 1700]);
        $this->assertNull(Product::query()->sole()->ai_category);
        $this->assertSame('typed', Product::query()->sole()->source['width']);
    }

    public function test_an_ai_answer_outside_the_limits_is_a_failure(): void
    {
        $this->read('https://shop.example/no-size');
        $this->ai()->answer('product-size', ['width' => 99999, 'depth' => null, 'height' => null, 'category' => 'other']);

        $this->findSize('https://shop.example/no-size')->assertJsonPath('status', 'failed');
    }

    public function test_the_ai_is_asked_only_about_a_page_that_was_read(): void
    {
        $this->postJson(route('products.find-size'), ['url' => 'https://shop.example/no-size'])->assertUnprocessable()->assertJsonPath('message', __('product.draft_gone'));
        $this->assertDatabaseEmpty('ai_calls');
    }

    public function test_the_ai_chooses_from_the_categories_of_the_library(): void
    {
        $models = File::json(resource_path('library/catalogue.json'))['models'];
        $used = array_unique(array_column($models, 'category'));

        $this->assertSame([], array_diff($used, SizeQuestion::CATEGORIES));
    }

    private function ai(): FakeProvider
    {
        $provider = app(AiProvider::class);
        $this->assertInstanceOf(FakeProvider::class, $provider);

        return $provider;
    }

    /** Press the button, and look at the call once it is over. */
    private function findSize(string $url): TestResponse
    {
        $id = $this->postJson(route('products.find-size'), ['url' => $url])->assertOk()->json('id');

        return $this->getJson(route('ai.calls.show', $id));
    }

    private function read(string $url, bool $again = false): TestResponse
    {
        return $this->postJson(route('products.read'), ['url' => $url, 'again' => $again]);
    }

    /** @param  array<string, mixed>  $values */
    private function save(array $values): TestResponse
    {
        return $this->post(route('products.store'), $values, ['Accept' => 'application/json']);
    }

    /**
     * What the form sends for a reading that the user leaves as it is.
     *
     * @param  array<string, mixed>  $reading
     * @return array<string, mixed>
     */
    private function valuesOf(array $reading): array
    {
        return array_intersect_key($reading, array_flip(['url', 'name', 'price', 'currency', 'width', 'depth', 'height', 'colour', 'category']));
    }
}
