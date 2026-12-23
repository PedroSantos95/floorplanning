<?php

namespace Tests\Feature\Homes;

use App\Ai\AiFailure;
use App\Ai\AiProvider;
use App\Ai\FakeProvider;
use App\Models\AiCall;
use App\Models\Home;
use App\Models\PlanImage;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\PlanPictures;
use Tests\TestCase;

class PlanDetectionTest extends TestCase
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

    public function test_the_same_image_is_read_once_wherever_it_lies(): void
    {
        $image = $this->upload();
        $this->assertSame([], $this->ai()->asked);

        $first = $this->detect($image)->assertJsonPath('status', 'done');
        $this->assertCount(12, $first->json('answer.walls'));
        $this->assertCount(18, $first->json('answer.openings'));

        $this->putJson(route('homes.image.placement.save', [$this->home, $image]), [
            'version' => 1,
            'placement' => ['x' => 900, 'y' => 0, 'rotation' => 12.5, 'mmPerPixel' => 8.5, 'opacity' => 50, 'hidden' => false],
        ])->assertOk();
        $this->detect($image)->assertJsonPath('id', $first->json('id'));

        // The same file once more, as another image.
        $this->detect($this->upload(replaces: $image))->assertJsonPath('id', $first->json('id'));

        $this->assertCount(1, $this->ai()->asked);
        $this->assertSame(1, AiCall::query()->count());
        $this->assertSame('plan-detection', AiCall::query()->sole()->purpose);
    }

    public function test_another_image_is_another_question(): void
    {
        $image = $this->upload();
        $this->detect($image);
        $this->detect($this->upload(PlanPictures::plan('png', 200, 100), $image));

        $this->assertCount(2, $this->ai()->asked);
    }

    public function test_the_image_is_reduced_and_the_prompt_names_its_size(): void
    {
        $this->detect($this->upload(PlanPictures::plan('png', 2000, 1501)));

        // The same case is in detection.test.mjs.
        $asked = $this->ai()->asked[0];
        $this->assertSame([1568, 1177], [$asked->image?->width, $asked->image?->height]);
        $this->assertStringContainsString('1568 x 1177 pixels', $asked->prompt);
        $this->assertSame('', $asked->material);
    }

    public function test_again_makes_a_new_call_and_its_answer_is_the_stored_one(): void
    {
        $image = $this->upload();
        $this->detect($image);
        $this->ai()->answer('plan-detection', ['walls' => [], 'openings' => []]);

        $this->detect($image, again: true)->assertJsonPath('answer.walls', []);
        $this->detect($image)->assertJsonPath('answer.walls', []);

        $this->assertCount(2, $this->ai()->asked);
    }

    public function test_two_presses_at_once_make_one_call(): void
    {
        Queue::fake();
        $image = $this->upload();

        $this->press($image)->assertOk()->assertJsonPath('status', 'waiting');
        $this->press($image)->assertConflict()->assertJsonPath('message', __('ai.busy'));
        $this->press($image, again: true)->assertConflict();

        $this->assertSame(1, AiCall::query()->count());
    }

    public function test_an_answer_that_cannot_be_used_is_not_asked_for_twice(): void
    {
        $image = $this->upload();
        $this->ai()->answer('plan-detection', ['walls' => 'many']);

        $this->detect($image)->assertJsonPath('failure', 'wrong_shape')->assertJsonPath('answer', null);
        $this->detect($image)->assertJsonPath('failure', 'wrong_shape');
        $this->assertCount(1, $this->ai()->asked);

        $this->detect($image, again: true);
        $this->assertCount(2, $this->ai()->asked);
    }

    public function test_too_many_walls_are_refused(): void
    {
        $wall = ['x1' => 1, 'y1' => 1, 'x2' => 90, 'y2' => 1, 'thickness' => 5];
        $this->ai()->answer('plan-detection', ['walls' => array_fill(0, 501, $wall), 'openings' => []]);

        $this->detect($this->upload())->assertJsonPath('failure', 'wrong_shape');
    }

    public function test_a_failed_call_can_be_tried_again(): void
    {
        $image = $this->upload();
        $this->ai()->answer('plan-detection', AiFailure::TimeLimit);

        $this->detect($image)->assertJsonPath('failure', 'time_limit')->assertJsonPath('message', __('ai.failed_time_limit'));
        $this->detect($image);

        $this->assertCount(2, $this->ai()->asked);
    }

    public function test_detection_changes_neither_the_plan_nor_the_image(): void
    {
        $image = $this->upload();
        $before = [$this->home->refresh()->getAttributes(), $image->getAttributes()];

        $this->detect($image);

        $this->assertSame($before, [$this->home->refresh()->getAttributes(), $image->refresh()->getAttributes()]);
    }

    public function test_again_is_yes_or_no(): void
    {
        $image = $this->upload();

        $this->postJson(route('homes.image.detect', [$this->home, $image]), ['again' => 'please'])->assertUnprocessable();
        $this->assertDatabaseEmpty('ai_calls');
    }

    public function test_a_missing_image_or_file_is_not_found(): void
    {
        $image = $this->upload();
        Storage::disk(PlanImage::DISK)->delete($image->path);

        $this->press($image)->assertNotFound();
        $image->delete();
        $this->press($image)->assertNotFound();
        $this->assertDatabaseEmpty('ai_calls');
    }

    public function test_another_user_can_neither_detect_nor_read_the_result(): void
    {
        $image = $this->upload();
        $call = $this->press($image)->json('id');
        $other = User::factory()->create();
        $own = Home::factory()->for($other)->create();
        $this->actingAs($other);

        // Through the home of the owner, and through a home of their own.
        foreach ([$this->home, $own] as $home) {
            foreach ([false, true] as $again) {
                $this->postJson(route('homes.image.detect', [$home, $image]), ['again' => $again])->assertNotFound();
            }
        }

        $this->getJson(route('ai.calls.show', $call))->assertNotFound();
        $this->assertCount(1, $this->ai()->asked);
        $this->assertSame(0, AiCall::query()->whereBelongsTo($other)->count());

        // The same picture in a home of their own is a question of their own.
        $this->home = $own;
        $theirs = $this->press($this->upload())->assertOk()->json('id');
        $this->assertNotSame($call, $theirs);

        auth()->logout();
        $this->press($image)->assertUnauthorized();
        $this->getJson(route('ai.calls.show', $call))->assertUnauthorized();
    }

    private function ai(): FakeProvider
    {
        $provider = app(AiProvider::class);
        $this->assertInstanceOf(FakeProvider::class, $provider);

        return $provider;
    }

    private function upload(?string $file = null, ?PlanImage $replaces = null): PlanImage
    {
        $this->call('POST', route('homes.image.store', [$this->home, 'x' => 0, 'y' => 0, 'replaces' => $replaces?->id]), server: [
            'HTTP_ACCEPT' => 'application/json',
            'CONTENT_TYPE' => 'application/octet-stream',
        ], content: $file ?? PlanPictures::plan('png'))->assertCreated();

        return $this->home->planImage()->sole();
    }

    private function press(PlanImage $image, bool $again = false): TestResponse
    {
        return $this->postJson(route('homes.image.detect', [$this->home, $image]), ['again' => $again]);
    }

    /** Press the button, and look at the call once it is over. */
    private function detect(PlanImage $image, bool $again = false): TestResponse
    {
        return $this->getJson(route('ai.calls.show', $this->press($image, $again)->assertOk()->json('id')));
    }
}
