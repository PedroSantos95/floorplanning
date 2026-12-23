<?php

namespace App\Http\Controllers;

use App\Ai\AiConnection;
use App\Homes\DetectionQuestion;
use App\Models\AiCall;
use App\Models\Home;
use App\Models\PlanImage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;

class PlanDetectionController extends Controller
{
    /**
     * Read the walls, doors and windows from the plan image of a home, or give
     * what was read before. `again` makes another call, which the user confirmed.
     */
    public function store(Request $request, Home $home, PlanImage $planImage, AiConnection $ai): JsonResponse
    {
        $again = $request->validate(['again' => ['sometimes', 'boolean:strict']])['again'] ?? false;
        $bytes = Storage::disk(PlanImage::DISK)->get($planImage->path);
        abort_if($bytes === null, 404);

        $user = $request->user();
        $question = DetectionQuestion::about($bytes);

        // An answer that cannot be used has cost a call too. Asking about the
        // same image once more is up to the user, like after any other answer.
        $known = $again ? null : AiCall::storedAnswer($user, $question) ?? AiCall::unusableAnswer($user, $question);

        return response()->json(($known ?? $ai->request($user, $question, $again))->forBrowser());
    }
}
