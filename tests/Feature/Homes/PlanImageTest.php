<?php

namespace Tests\Feature\Homes;

use App\Homes\Limits;
use App\Models\Home;
use App\Models\PlanImage;
use App\Models\User;
use Closure;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\PlanPictures;
use Tests\TestCase;

class PlanImageTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    private Home $home;

    protected function setUp(): void
    {
        parent::setUp();

        $this->user = User::factory()->create();
        $this->home = Home::factory()->for($this->user)->create();
        $this->actingAs($this->user);
    }

    #[DataProvider('types')]
    public function test_an_image_is_stored_privately_and_shown_to_its_owner(string $type, string $mimeType): void
    {
        $response = $this->upload(PlanPictures::plan($type, 420, 350), ['x' => 1200, 'y' => -300])->assertCreated();

        $image = $this->home->planImage()->sole();
        $response->assertExactJson(['planImage' => [
            'id' => $image->id,
            'url' => "/homes/{$this->home->id}/image/{$image->id}",
            'width' => 420,
            'height' => 350,
            'placement' => ['x' => 1200, 'y' => -300, 'rotation' => 0, 'mmPerPixel' => null, 'opacity' => 50, 'hidden' => false],
            'placementVersion' => 1,
        ]]);

        $shown = $this->get($image->forEditor()['url'])->assertOk()
            ->assertHeader('Content-Type', $mimeType)
            ->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertStringContainsString('private', (string) $shown->headers->get('Cache-Control'));
        $this->assertStringContainsString('no-cache', (string) $shown->headers->get('Cache-Control'));
        $this->assertSame([420, 350], array_slice((array) getimagesizefromstring($shown->streamedContent()), 0, 2));

        // The browser has it already and may go on showing it.
        $this->get($image->forEditor()['url'], ['If-None-Match' => $shown->headers->get('ETag')])->assertStatus(304);
    }

    /**
     * @return array<string, array{string, string}>
     */
    public static function types(): array
    {
        return ['PNG' => ['png', 'image/png'], 'JPEG' => ['jpg', 'image/jpeg'], 'WebP' => ['webp', 'image/webp']];
    }

    public function test_the_editor_gets_the_image_with_the_home(): void
    {
        $this->get(route('homes.show', $this->home))
            ->assertInertia(fn (Assert $page) => $page->where('home.planImage', null));

        $image = $this->uploaded();

        $this->get(route('homes.show', $this->home))
            ->assertInertia(fn (Assert $page) => $page->where('home.planImage', $image->forEditor()));
    }

    public function test_metadata_such_as_the_location_is_not_stored(): void
    {
        $photo = PlanPictures::photo(orientation: 1);
        $this->assertStringContainsString('SECRET-PLACE', $photo);

        $this->upload($photo)->assertCreated();

        $stored = $this->storedFile();
        $this->assertStringNotContainsString('SECRET-PLACE', $stored);
        $this->assertStringNotContainsString('Exif', $stored);
    }

    public function test_bytes_after_the_picture_are_not_stored(): void
    {
        $this->upload(PlanPictures::plan('png').'<script>alert(1)</script>')->assertCreated();

        $this->assertStringNotContainsString('script', $this->storedFile());
    }

    /**
     * The photo is 40 by 20 pixels with a dark top left quarter.
     *
     * @param  array{int, int}  $size
     * @param  array{int, int}  $dark
     */
    #[DataProvider('orientations')]
    public function test_a_photo_is_turned_the_way_it_was_taken(int $orientation, array $size, array $dark): void
    {
        $this->upload(PlanPictures::photo($orientation))->assertCreated();

        $image = $this->home->planImage()->sole();
        $this->assertSame($size, [$image->width, $image->height]);

        $picture = imagecreatefromstring($this->storedFile());
        $this->assertNotFalse($picture);

        foreach ([[0, 0], [1, 0], [0, 1], [1, 1]] as $quarter) {
            $colour = imagecolorat($picture, (int) (($quarter[0] + 0.5) * $size[0] / 2), (int) (($quarter[1] + 0.5) * $size[1] / 2));
            $this->assertSame($quarter === $dark, ($colour & 0xFF) < 128, implode(',', $quarter));
        }
    }

    /**
     * @return array<int, array{int, array{int, int}, array{int, int}}>
     */
    public static function orientations(): array
    {
        return [
            1 => [1, [40, 20], [0, 0]],
            2 => [2, [40, 20], [1, 0]],
            3 => [3, [40, 20], [1, 1]],
            4 => [4, [40, 20], [0, 1]],
            5 => [5, [20, 40], [0, 0]],
            6 => [6, [20, 40], [1, 0]],
            7 => [7, [20, 40], [1, 1]],
            8 => [8, [20, 40], [0, 1]],
        ];
    }

    public function test_a_large_image_is_reduced_and_keeps_its_proportions(): void
    {
        $this->upload(PlanPictures::plan('png', 5000, 2500))->assertCreated();

        $image = $this->home->planImage()->sole();
        $this->assertSame([4000, 2000], [$image->width, $image->height]);
        $this->assertSame([4000, 2000], array_slice((array) getimagesizefromstring($this->storedFile()), 0, 2));
    }

    public function test_transparent_parts_become_white(): void
    {
        $picture = imagecreatetruecolor(10, 10);
        imagesavealpha($picture, true);
        imagefill($picture, 0, 0, (int) imagecolorallocatealpha($picture, 0, 0, 0, 127));

        $this->upload(PlanPictures::encode($picture, 'png'))->assertCreated();

        $stored = imagecreatefromstring($this->storedFile());
        $this->assertNotFalse($stored);
        $this->assertSame(0xFFFFFF, imagecolorat($stored, 5, 5));
    }

    /**
     * @param  Closure(): string  $file
     */
    #[DataProvider('refusedFiles')]
    public function test_a_file_that_is_not_an_accepted_image_is_refused(Closure $file, string $message): void
    {
        $this->upload($file())->assertUnprocessable()->assertJsonValidationErrors(['image' => $message]);

        $this->assertDatabaseEmpty('plan_images');
        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    /**
     * @return array<string, array{Closure(): string, string}>
     */
    public static function refusedFiles(): array
    {
        $notAnImage = 'This file is not a PNG, JPEG or WebP image that can be read.';

        return [
            'empty' => [fn (): string => '', $notAnImage],
            // The name is never sent, so it does not matter that it ends in .png.
            'text' => [fn (): string => 'This is a text file.', $notAnImage],
            'SVG' => [fn (): string => '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>', $notAnImage],
            'GIF' => [fn (): string => PlanPictures::plan('gif'), $notAnImage],
            'PDF' => [fn (): string => "%PDF-1.7\n", $notAnImage],
            'only the start of a PNG' => [fn (): string => substr(PlanPictures::plan('png'), 0, 40), $notAnImage],
            // Reading it would take about 40 GB of memory.
            'a small file that claims many pixels' => [
                fn (): string => PlanPictures::pngThatClaims(100_000, 100_000),
                'This image has too many pixels. It can have up to 40 million',
            ],
            'one pixel row over the limit' => [
                fn (): string => PlanPictures::pngThatClaims(8000, 5001),
                'This image has too many pixels.',
            ],
            'too many bytes' => [
                fn (): string => str_pad(PlanPictures::plan('png'), Limits::count('planImageBytes') + 1, "\0"),
                'This file is too large. An image can have up to 8 MB.',
            ],
        ];
    }

    public function test_an_image_of_exactly_the_largest_file_size_is_accepted(): void
    {
        $this->upload(str_pad(PlanPictures::plan('png'), Limits::count('planImageBytes'), "\0"))->assertCreated();
    }

    public function test_the_place_of_a_new_image_must_be_on_the_plan(): void
    {
        foreach ([['x' => 500001], ['y' => 'left'], ['x' => 1.5]] as $query) {
            $this->upload(PlanPictures::plan('png'), $query)->assertUnprocessable()->assertJsonValidationErrors(array_key_first($query));
        }

        $this->assertDatabaseEmpty('plan_images');
    }

    public function test_another_image_replaces_the_first_only_when_the_user_agreed(): void
    {
        $first = $this->uploaded();

        $this->upload(PlanPictures::plan('jpg'))->assertConflict();
        $this->upload(PlanPictures::plan('jpg'), ['replaces' => $first->id + 1])->assertConflict();
        $this->assertTrue($this->home->planImage()->sole()->is($first));
        Storage::disk('local')->assertExists($first->path);
        $this->assertCount(1, Storage::disk('local')->allFiles());

        $this->upload(PlanPictures::plan('jpg', 100, 50), ['replaces' => $first->id])->assertCreated();

        $second = $this->home->planImage()->sole();
        $this->assertSame(100, $second->width);
        $this->assertNull($second->placement['mmPerPixel']);
        $this->assertSame([$second->path], Storage::disk('local')->allFiles());
        $this->get($first->forEditor()['url'])->assertNotFound();
    }

    public function test_an_image_that_was_removed_meanwhile_cannot_be_replaced(): void
    {
        $this->upload(PlanPictures::plan('png'), ['replaces' => 1])->assertConflict();

        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_the_placement_is_saved_with_a_version(): void
    {
        $image = $this->uploaded();
        $placement = $this->placement(['x' => 40, 'rotation' => 12.5, 'mmPerPixel' => 10.123456789, 'hidden' => true]);

        $this->savePlacement($image, $placement, 1)->assertOk()->assertExactJson(['version' => 2]);
        $this->savePlacement($image, $placement, 1)->assertOk()->assertExactJson(['version' => 2]);
        $this->assertEquals($placement, $image->fresh()?->placement);

        $this->savePlacement($image, $this->placement(), 1)->assertConflict()->assertJson(['version' => 2]);
        $this->assertEquals($placement, $image->fresh()->placement);
    }

    #[DataProvider('invalidPlacements')]
    public function test_a_placement_that_fails_the_check_is_not_stored(string $field, mixed $value): void
    {
        $image = $this->uploaded();

        $this->savePlacement($image, $this->placement([$field => $value]), 1)
            ->assertUnprocessable()
            ->assertJsonValidationErrors($field === 'path' ? 'placement' : "placement.{$field}");

        $this->assertSame(1, $image->fresh()?->placement_version);
    }

    /**
     * @return array<string, array{string, mixed}>
     */
    public static function invalidPlacements(): array
    {
        return [
            'decimal position' => ['x', 0.5],
            'position out of range' => ['y', -500001],
            'a full turn' => ['rotation', 360],
            'turned below zero' => ['rotation', -1],
            'rotation as text' => ['rotation', '90'],
            'scale of zero' => ['mmPerPixel', 0],
            'scale out of range' => ['mmPerPixel', 1001],
            'scale as text' => ['mmPerPixel', '10'],
            'invisible' => ['opacity', 9],
            'more than opaque' => ['opacity', 101],
            'hidden as a number' => ['hidden', 1],
            'unknown key' => ['path', '../../.env'],
        ];
    }

    public function test_removing_the_image_deletes_its_file(): void
    {
        $image = $this->uploaded();

        $this->delete(route('homes.image.destroy', [$this->home, $image]))->assertNoContent();

        $this->assertDatabaseEmpty('plan_images');
        $this->assertSame([], Storage::disk('local')->allFiles());
        $this->get($image->forEditor()['url'])->assertNotFound();
        $this->delete(route('homes.image.destroy', [$this->home, $image]))->assertNotFound();
    }

    public function test_deleting_a_home_deletes_its_image_and_no_other(): void
    {
        $this->uploaded();
        $kept = $this->uploaded(Home::factory()->for($this->user)->create());

        $this->delete(route('homes.destroy', $this->home))->assertRedirect();

        $this->assertSame([$kept->path], Storage::disk('local')->allFiles());
        $this->assertTrue(PlanImage::query()->sole()->is($kept));
    }

    public function test_deleting_an_account_deletes_its_images(): void
    {
        $this->uploaded();
        $this->uploaded(Home::factory()->for($this->user)->create());

        $this->user->delete();

        $this->assertDatabaseEmpty('plan_images');
        $this->assertSame([], Storage::disk('local')->allFiles());
    }

    public function test_another_user_gets_404_for_everything_and_changes_nothing(): void
    {
        $image = $this->uploaded();
        $before = $image->fresh()?->getAttributes();
        $other = User::factory()->create();
        $own = Home::factory()->for($other)->create();
        $this->actingAs($other);

        // Through the home of the owner, and through a home of their own.
        foreach ([$this->home, $own] as $home) {
            $this->get(route('homes.image.show', [$home, $image]))->assertNotFound();
            $this->savePlacement($image, $this->placement(['x' => 9]), 1, $home)->assertNotFound();
            $this->savePlacement($image, [], 1, $home)->assertNotFound();
            $this->delete(route('homes.image.destroy', [$home, $image]))->assertNotFound();
        }

        $this->upload(PlanPictures::plan('png'))->assertNotFound();
        $this->upload(PlanPictures::plan('png'), ['replaces' => $image->id])->assertNotFound();
        $this->upload('not an image', ['x' => 'wrong'])->assertNotFound();
        // An id says nothing about whether the image exists.
        $this->get("/homes/{$this->home->id}/image/999")->assertNotFound();
        // The file is not in a public place either.
        $this->assertFalse($this->get("/storage/{$image->path}")->isSuccessful());
        $this->assertFileDoesNotExist(public_path($image->path));

        $this->assertSame($before, $image->fresh()->getAttributes());
        Storage::disk('local')->assertExists($image->path);
        $this->assertDatabaseCount('plan_images', 1);
    }

    public function test_an_image_is_reached_only_through_its_own_home(): void
    {
        $image = $this->uploaded(Home::factory()->for($this->user)->create());

        $this->get(route('homes.image.show', [$this->home, $image]))->assertNotFound();
        $this->delete(route('homes.image.destroy', [$this->home, $image]))->assertNotFound();
        $this->savePlacement($image, $this->placement(), 1)->assertNotFound();
    }

    public function test_guests_get_no_image(): void
    {
        $image = $this->uploaded();
        $this->app['auth']->forgetGuards();

        $this->get(route('homes.image.show', [$this->home, $image]))->assertRedirect(route('login'));
        $this->upload(PlanPictures::plan('png'))->assertUnauthorized();
    }

    /**
     * @param  array<string, mixed>  $query
     */
    private function upload(string $file, array $query = [], ?Home $home = null): TestResponse
    {
        return $this->call('POST', route('homes.image.store', [$home ?? $this->home, 'x' => 0, 'y' => 0, ...$query]), server: [
            'HTTP_ACCEPT' => 'application/json',
            'CONTENT_TYPE' => 'application/octet-stream',
        ], content: $file);
    }

    private function uploaded(?Home $home = null): PlanImage
    {
        $this->upload(PlanPictures::plan('png'), home: $home)->assertCreated();

        return ($home ?? $this->home)->planImage()->sole();
    }

    private function storedFile(): string
    {
        return (string) Storage::disk('local')->get($this->home->planImage()->sole()->path);
    }

    /**
     * @param  array<string, mixed>  $changes
     * @return array<string, mixed>
     */
    private function placement(array $changes = []): array
    {
        return ['x' => 0, 'y' => 0, 'rotation' => 0, 'mmPerPixel' => null, 'opacity' => 50, 'hidden' => false, ...$changes];
    }

    /**
     * @param  array<string, mixed>  $placement
     */
    private function savePlacement(PlanImage $image, array $placement, int $version, ?Home $home = null): TestResponse
    {
        return $this->putJson(
            route('homes.image.placement.save', [$home ?? $this->home, $image]),
            ['version' => $version, 'placement' => $placement],
        );
    }
}
