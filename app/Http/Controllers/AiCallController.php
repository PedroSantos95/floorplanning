<?php

namespace App\Http\Controllers;

use App\Models\AiCall;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AiCallController extends Controller
{
    /**
     * How a call of the signed-in user is doing. The browser asks this while
     * the call runs.
     */
    public function show(Request $request, AiCall $aiCall): JsonResponse
    {
        AiCall::giveUpStale($request->user());

        return response()->json($aiCall->refresh()->forBrowser());
    }
}
