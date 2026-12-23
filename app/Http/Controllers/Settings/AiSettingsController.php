<?php

namespace App\Http\Controllers\Settings;

use App\Ai\AiConnection;
use App\Http\Controllers\Controller;
use App\Models\AiCall;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class AiSettingsController extends Controller
{
    /**
     * Show whether the AI is connected and how often the user has called it.
     */
    public function show(Request $request, AiConnection $ai): Response
    {
        return Inertia::render('settings/Ai', [
            'switchedOn' => config('ai.provider') !== 'off',
            'provider' => $ai->providerName(),
            'calls' => AiCall::countsFor($request->user()),
        ]);
    }
}
