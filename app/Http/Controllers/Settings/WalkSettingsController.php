<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
use App\Http\Requests\Settings\WalkSettingsRequest;
use Illuminate\Http\Request;
use Illuminate\Http\Response as EmptyResponse;
use Inertia\Inertia;
use Inertia\Response;

class WalkSettingsController extends Controller
{
    /**
     * Show the user's height and eye heights.
     */
    public function edit(Request $request): Response
    {
        return Inertia::render('settings/Walking', [
            'walkSettings' => $request->user()->walkSettings(),
        ]);
    }

    /**
     * Save the signed-in user's height and eye heights.
     */
    public function update(WalkSettingsRequest $request): EmptyResponse
    {
        $request->user()->saveWalkSettings($request->height(), $request->eyeHeights());

        return response()->noContent();
    }
}
