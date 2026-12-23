<?php

namespace Tests\Feature\Ai;

use App\Ai\AiConnection;
use App\Ai\AiFailure;
use App\Ai\AiImage;
use App\Ai\AiProvider;
use App\Ai\AiRefused;
use App\Ai\AiRequest;
use App\Ai\FakeProvider;
use App\Ai\OffProvider;
use App\Jobs\RunAiCall;
use App\Models\AiCall;
use App\Models\User;
use Illuminate\Container\Container;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Facade;
use Illuminate\Support\Facades\Queue;
use Illuminate\Testing\TestResponse;
use Inertia\Testing\AssertableInertia;
use InvalidArgumentException;
use PHPUnit\Framework\AssertionFailedError;
use Symfony\Component\HttpFoundation\Response;
use Tests\TestCase;

class AiConnectionTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_call_is_recorded_with_its_answer(): void
    {
        $user = User::factory()->create();

        $call = $this->ai()->request($user, $this->question());

        $this->assertSame(AiCall::DONE, $call->status);
        $this->assertSame(['word' => 'ready'], $call->answer);
        $this->assertSame($user->id, $call->user_id);
        $this->assertSame('example', $call->purpose);
        $this->assertSame($this->question()->fingerprint(), $call->fingerprint);
        $this->assertNotNull($call->duration_ms);
        $this->assertNull($call->active_user_id);
        $this->assertCount(1, $this->fake()->asked);
    }

    public function test_the_same_question_gives_the_stored_answer_without_a_call(): void
    {
        $user = User::factory()->create();
        $first = $this->ai()->request($user, $this->question());

        $this->assertTrue($first->is($this->ai()->request($user, $this->question())));
        $this->assertCount(1, $this->fake()->asked);

        // Another question and another user are calls of their own.
        $this->ai()->request($user, $this->question('Something else'));
        $this->ai()->request(User::factory()->create(), $this->question());
        $this->assertCount(3, $this->fake()->asked);
        $this->assertSame(['today' => 2, 'total' => 2], AiCall::countsFor($user));
    }

    public function test_a_stored_answer_does_not_need_a_connection(): void
    {
        $user = User::factory()->create();
        $first = $this->ai()->request($user, $this->question());
        $this->app->instance(AiProvider::class, new OffProvider);

        $this->assertTrue($first->is($this->ai()->request($user, $this->question())));
    }

    public function test_the_user_can_ask_again_on_purpose(): void
    {
        $user = User::factory()->create();
        $this->ai()->request($user, $this->question());
        $this->fake()->answer('example', ['word' => 'better']);

        $again = $this->ai()->request($user, $this->question(), again: true);

        $this->assertSame(['word' => 'better'], $again->answer);
        $this->assertTrue($again->is($this->ai()->request($user, $this->question())));
        $this->assertSame(2, AiCall::countsFor($user)['total']);
    }

    public function test_a_failed_call_is_tried_again_only_when_the_user_asks_again(): void
    {
        $user = User::factory()->create();
        $this->fake()->answer('example', AiFailure::TimeLimit);

        $failed = $this->ai()->request($user, $this->question());

        $this->assertSame(AiCall::FAILED, $failed->status);
        $this->assertSame(AiFailure::TimeLimit, $failed->failure);
        $this->assertNull($failed->active_user_id);
        $this->assertCount(1, $this->fake()->asked);

        $this->fake()->answer('example', ['word' => 'ready']);
        $second = $this->ai()->request($user, $this->question());

        $this->assertFalse($failed->is($second));
        $this->assertSame(['word' => 'ready'], $second->answer);
        $this->assertSame(['today' => 2, 'total' => 2], AiCall::countsFor($user));
    }

    public function test_an_answer_with_another_shape_is_a_failure_and_is_not_kept(): void
    {
        $user = User::factory()->create();

        foreach ([['word' => 5], [], ['word' => 'ready', 'extra' => true]] as $wrong) {
            $this->fake()->answer('example', $wrong);
            $call = $this->ai()->request($user, $this->question());

            $this->assertSame(AiFailure::WrongShape, $call->failure);
            $this->assertNull($call->answer);
        }
    }

    public function test_one_call_at_a_time_for_each_user(): void
    {
        Queue::fake();
        [$user, $other] = User::factory()->count(2)->create()->all();
        $first = $this->ai()->request($user, $this->question());
        $this->assertSame(AiCall::WAITING, $first->status);

        foreach ([$this->question(), $this->question('Something else')] as $question) {
            $this->assertRefused(__('ai.busy'), $user, $question);
        }

        $this->ai()->request($other, $this->question());
        Queue::assertPushed(RunAiCall::class, 2);
        $this->assertDatabaseCount('ai_calls', 2);

        // The database itself refuses the second of two requests that arrive together.
        $this->expectException(UniqueConstraintViolationException::class);
        AiCall::start($user, $this->question());
    }

    public function test_without_a_connection_nothing_starts(): void
    {
        $this->app->instance(AiProvider::class, new OffProvider);

        $this->assertRefused(__('ai.not_connected'), User::factory()->create(), $this->question());
        $this->assertDatabaseCount('ai_calls', 0);
    }

    public function test_the_connection_is_off_unless_a_setting_turns_it_on(): void
    {
        $setting = getenv('AI_PROVIDER');

        try {
            putenv('AI_PROVIDER');
            unset($_ENV['AI_PROVIDER'], $_SERVER['AI_PROVIDER']);
            $this->assertSame('off', (require config_path('ai.php'))['provider']);
        } finally {
            putenv("AI_PROVIDER={$setting}");
            $_ENV['AI_PROVIDER'] = $_SERVER['AI_PROVIDER'] = $setting;
        }

        config(['ai.provider' => 'something']);
        $this->app->forgetInstance(AiProvider::class);
        $this->expectException(InvalidArgumentException::class);
        $this->app->make(AiProvider::class);
    }

    public function test_a_call_that_no_worker_starts_is_given_up_and_never_made(): void
    {
        Queue::fake();
        $user = User::factory()->create();
        $call = $this->ai()->request($user, $this->question());

        $this->travel(119)->seconds();
        $this->assertStatus('waiting', $user, $call);

        $this->travel(2)->seconds();
        $this->assertStatus('failed', $user, $call)->assertJsonPath('message', __('ai.failed_not_started'));

        // A worker that comes later must not spend the call.
        (new RunAiCall($call->id, $this->question()))->handle($this->fake());
        $this->assertSame([], $this->fake()->asked);
        $this->assertSame(['today' => 0, 'total' => 0], AiCall::countsFor($user));

        $this->assertSame(AiCall::WAITING, $this->ai()->request($user, $this->question())->status);
    }

    public function test_a_call_whose_worker_stopped_is_given_up(): void
    {
        Queue::fake();
        $user = User::factory()->create();
        $call = $this->ai()->request($user, $this->question());
        $this->assertTrue(AiCall::markRunning($call->id));

        $this->travel(209)->seconds();
        $this->assertStatus('running', $user, $call);
        $this->assertRefused(__('ai.busy'), $user, $this->question());

        $this->travel(2)->seconds();
        $this->ai()->request($user, $this->question());
        $this->assertStatus('failed', $user, $call)->assertJsonPath('message', __('ai.failed_interrupted'));
        $this->assertSame(1, AiCall::countsFor($user)['total']);
    }

    public function test_the_job_can_be_queued_with_an_image(): void
    {
        config(['queue.default' => 'database']);
        ob_start();
        imagejpeg(imagecreatetruecolor(9, 9));
        $image = AiImage::fromBytes((string) ob_get_clean(), 100);
        $user = User::factory()->create();
        $question = new AiRequest('example', 'Look', $this->question()->shape->schema, image: $image);

        $call = $this->ai()->request($user, $question);
        $this->assertSame(AiCall::WAITING, $call->status);

        $this->artisan('queue:work', ['--once' => true])->assertSuccessful();

        $this->assertSame(AiCall::DONE, $call->refresh()->status);
        $this->assertSame($image->base64, $this->fake()->asked[0]->image?->base64);
        $this->assertDatabaseCount('jobs', 0);
    }

    public function test_a_user_reads_only_their_own_calls(): void
    {
        [$user, $other] = User::factory()->count(2)->create()->all();
        $call = $this->ai()->request($user, $this->question());

        $this->actingAs($user)->getJson(route('ai.calls.show', $call))->assertExactJson([
            'id' => $call->id,
            'status' => 'done',
            'answer' => ['word' => 'ready'],
            'failure' => null,
            'message' => null,
        ]);

        $this->actingAs($other)->getJson(route('ai.calls.show', $call))->assertNotFound();
        $this->actingAs($other)->getJson(route('ai.calls.show', $call->id + 1))->assertNotFound();
        $this->actingAs($other)->putJson(route('ai.calls.show', $call))->assertMethodNotAllowed();
        $this->assertSame(['today' => 0, 'total' => 0], AiCall::countsFor($other));

        auth()->logout();
        $this->getJson(route('ai.calls.show', $call))->assertUnauthorized();
    }

    public function test_the_settings_page_shows_the_connection_and_the_users_own_calls(): void
    {
        [$user, $other] = User::factory()->count(2)->create()->all();
        $this->get(route('ai.settings'))->assertRedirect(route('login'));

        $this->travelTo('2026-12-23 23:59:00');
        $this->ai()->request($user, $this->question());
        $this->travelTo('2026-12-24 00:01:00');
        $this->ai()->request($user, $this->question('Something else'));
        $this->ai()->request($other, $this->question());

        $this->actingAs($user)->get(route('ai.settings'))->assertInertia(fn (AssertableInertia $page) => $page
            ->component('settings/Ai')
            ->where('aiConnected', true)
            ->where('switchedOn', true)
            ->where('calls', ['today' => 1, 'total' => 2]));

        // Switched on, but the tool is not there.
        config(['ai.provider' => 'claude']);
        $this->app->forgetInstance(AiProvider::class);
        $this->get(route('ai.settings'))->assertInertia(fn (AssertableInertia $page) => $page
            ->where('aiConnected', false)
            ->where('switchedOn', true)
            ->where('provider', 'Claude Code'));

        config(['ai.provider' => 'off']);
        $this->app->forgetInstance(AiProvider::class);
        $this->get(route('ai.settings'))->assertInertia(fn (AssertableInertia $page) => $page
            ->where('aiConnected', false)
            ->where('switchedOn', false));
        $this->get(route('dashboard'))->assertInertia(fn (AssertableInertia $page) => $page->where('aiConnected', false));
    }

    public function test_a_test_that_starts_the_real_tool_fails(): void
    {
        $test = new class('attempt') extends TestCase
        {
            public function attempt(): void
            {
                // The program exists, so only the guard in Tests\TestCase stops it.
                config(['ai.provider' => 'claude', 'ai.claude.command' => PHP_BINARY]);
                $this->app->forgetInstance(AiProvider::class);

                try {
                    $this->app->make(AiProvider::class)->ask(new AiRequest('example', 'Read', [
                        'type' => 'object', 'additionalProperties' => false, 'properties' => [],
                    ]));
                } catch (\LogicException) {
                    // As a job would, which must not hide it.
                }
            }

            public function runGuarded(): void
            {
                $this->setUp();
                $this->attempt();
                $this->tearDown();
            }
        };

        $app = $this->app;

        try {
            $test->runGuarded();
        } catch (AssertionFailedError $error) {
            $this->assertStringContainsString('A test tried to start an AI tool.', $error->getMessage());

            return;
        } finally {
            Container::setInstance($app);
            Facade::setFacadeApplication($app);
        }

        $this->fail('The attempt was not noticed.');
    }

    private function ai(): AiConnection
    {
        return $this->app->make(AiConnection::class);
    }

    private function fake(): FakeProvider
    {
        $provider = $this->app->make(AiProvider::class);
        $this->assertInstanceOf(FakeProvider::class, $provider);

        return $provider;
    }

    /**
     * Its recorded answer is tests/fixtures/ai/example.json.
     */
    private function question(string $material = 'Some text'): AiRequest
    {
        return new AiRequest('example', 'Which word?', [
            'type' => 'object',
            'additionalProperties' => false,
            'required' => ['word'],
            'properties' => ['word' => ['type' => 'string']],
        ], $material);
    }

    private function assertRefused(string $message, User $user, AiRequest $question): void
    {
        try {
            $this->ai()->request($user, $question);
        } catch (AiRefused $refused) {
            $this->assertSame($message, $refused->getMessage());
            $this->assertSame(409, $refused->render()->status());

            return;
        }

        $this->fail('The request was not refused.');
    }

    /**
     * @return TestResponse<Response>
     */
    private function assertStatus(string $status, User $user, AiCall $call): TestResponse
    {
        return $this->actingAs($user)->getJson(route('ai.calls.show', $call))->assertJsonPath('status', $status);
    }
}
