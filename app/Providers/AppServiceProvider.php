<?php

namespace App\Providers;

use App\Ai\AiProvider;
use App\Ai\ClaudeCliProvider;
use App\Ai\FakeProvider;
use App\Ai\LocalToolRunner;
use App\Ai\OffProvider;
use App\Ai\ToolRunner;
use App\Products\Fetch\CurlTransport;
use App\Products\Fetch\HostResolver;
use App\Products\Fetch\SystemResolver;
use App\Products\Fetch\Transport;
use Carbon\CarbonImmutable;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Contracts\Foundation\Application;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Date;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;
use Illuminate\Validation\Rules\Password;
use InvalidArgumentException;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->app->bind(ToolRunner::class, LocalToolRunner::class);

        $this->app->singleton(AiProvider::class, fn (Application $app): AiProvider => match (config('ai.provider')) {
            'off' => new OffProvider,
            'claude' => new ClaudeCliProvider(
                $app->make(ToolRunner::class),
                config()->string('ai.claude.command'),
                config()->string('ai.claude.model'),
                config()->string('ai.claude.effort'),
                config()->integer('ai.time_limit'),
            ),
            'fake' => new FakeProvider(config()->string('ai.fake.answers'), config()->integer('ai.fake.seconds')),
            default => throw new InvalidArgumentException('AI_PROVIDER must be off, claude or fake.'),
        });
        $this->app->bind(HostResolver::class, SystemResolver::class);
        $this->app->bind(Transport::class, CurlTransport::class);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        $this->configureDefaults();
        $this->configureSharing();
    }

    /**
     * Limit the pages that open without signing in, and keep their addresses
     * out of the files of the local Inertia developer tools.
     */
    protected function configureSharing(): void
    {
        // Counts every request, whether its link works or not.
        RateLimiter::for('shared-pages', fn (Request $request): Limit => Limit::perMinute(60)->by((string) $request->ip()));

        config()->push('inertia.devtools.except', 'share/*');
        config()->push('inertia.devtools.except', 'homes/*/share-links');
    }

    /**
     * Configure default behaviors for production-ready applications.
     */
    protected function configureDefaults(): void
    {
        Date::use(CarbonImmutable::class);

        DB::prohibitDestructiveCommands(
            app()->isProduction(),
        );

        Password::defaults(fn (): ?Password => app()->isProduction()
            ? Password::min(12)
                ->mixedCase()
                ->letters()
                ->numbers()
                ->symbols()
                ->uncompromised()
            : null,
        );
    }
}
