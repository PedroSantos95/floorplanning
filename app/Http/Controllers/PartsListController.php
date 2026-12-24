<?php

namespace App\Http\Controllers;

use App\Ai\AiConnection;
use App\Models\AiCall;
use App\Models\PartsList;
use App\Models\Product;
use App\Products\Parts\CheckedParts;
use App\Products\Parts\RefusedParts;
use App\Products\PartsQuestion;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

/**
 * The custom model of a product, built from its photo.
 */
class PartsListController extends Controller
{
    /**
     * Ask the AI for the shapes of a product, or give the answer from before.
     * `again` makes another call, which the user confirmed.
     */
    public function ask(Request $request, Product $product, AiConnection $ai): JsonResponse
    {
        $again = $request->validate(['again' => ['sometimes', 'boolean:strict']])['again'] ?? false;
        $user = $request->user();
        $question = PartsQuestion::about($product);

        if ($question === null) {
            return response()->json(['message' => __('custom_model.needs_photo')], 422);
        }

        // An answer that cannot be used has cost a call too.
        $known = $again ? null : AiCall::storedAnswer($user, $question) ?? AiCall::unusableAnswer($user, $question);

        return response()->json(($known ?? $ai->request($user, $question, $again))->forBrowser());
    }

    /**
     * Check the answer and give the product its custom model. The answer is the
     * one that is stored here. Nothing of it comes from the browser.
     */
    public function build(Request $request, Product $product): JsonResponse
    {
        $question = PartsQuestion::about($product);
        $call = $question === null ? null : AiCall::storedAnswer($request->user(), $question);

        if ($call?->answer === null || $product->image_path === null) {
            // The photo, the name or a size changed while the AI was working.
            return response()->json(['message' => __('custom_model.product_changed')], 422);
        }

        try {
            $checked = CheckedParts::from($call->answer, $product->width_mm, $product->depth_mm, $product->height_mm);
        } catch (RefusedParts $refused) {
            Log::warning('A parts list was refused.', ['call' => $call->id, 'reason' => $refused->getMessage()]);

            return response()->json(['message' => __('custom_model.refused')], 422);
        }

        $product->setRelation('partsList', PartsList::store($product, $checked, $product->image_path));

        return response()->json(['product' => $product->forEditor()]);
    }
}
