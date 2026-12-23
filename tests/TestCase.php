<?php

namespace Tests;

use App\Ai\ToolRunner;
use App\Models\PlanImage;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Laravel\Fortify\Features;

abstract class TestCase extends BaseTestCase
{
    /**
     * No test starts a program through the AI connection. One that tries is
     * refused, and the test fails even when the app catches the refusal.
     *
     * No test touches the uploaded files of this installation either. The ids
     * in a test are also ids of real homes, whose files a test would delete.
     */
    protected function setUp(): void
    {
        parent::setUp();

        // Each process has its own folder, so parts of the suite can run together.
        $files = storage_path('framework/testing/disks/'.getmypid());
        Storage::set(PlanImage::DISK, Storage::build(['driver' => 'local', 'root' => $files]));
        $this->beforeApplicationDestroyed(fn () => File::deleteDirectory($files));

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
