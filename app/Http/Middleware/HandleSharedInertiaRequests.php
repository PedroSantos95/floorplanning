<?php

namespace App\Http\Middleware;

use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Middleware;

/**
 * Inertia for pages that open without signing in. Unlike HandleInertiaRequests
 * it shares nothing about a user, and must not extend it.
 */
class HandleSharedInertiaRequests extends Middleware
{
    /**
     * @return array<string, mixed>
     */
    public function share(Request $request): array
    {
        // Also drop what other code has shared with every page.
        Inertia::flushShared();

        return [
            ...parent::share($request),
            'name' => config('app.name'),
        ];
    }
}
