<?php

namespace Tests;

use App\Ai\ToolRunner;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Laravel\Fortify\Features;

abstract class TestCase extends BaseTestCase
{
    /**
     * No test starts a program through the AI connection. One that tries is
     * refused, and the test fails even when the app catches the refusal.
     */
    protected function setUp(): void
    {
        parent::setUp();

        $runner = new ForbiddenToolRunner;
        $this->app->instance(ToolRunner::class, $runner);
        $this->beforeApplicationDestroyed(function () use ($runner): void {
            $this->assertSame([], $runner->tried, 'A test tried to start an AI tool.');
        });
    }

    protected function skipUnlessFortifyHas(string $feature, ?string $message = null): void
    {
        if (! Features::enabled($feature)) {
            $this->markTestSkipped($message ?? "Fortify feature [{$feature}] is not enabled.");
        }
    }
}
