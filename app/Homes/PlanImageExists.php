<?php

namespace App\Homes;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * The home has another image than the one the user agreed to replace, for
 * example because it was uploaded in another tab.
 */
final class PlanImageExists extends RuntimeException
{
    /**
     * An expected answer, not an error to log.
     */
    public function report(): bool
    {
        return true;
    }

    public function render(): JsonResponse
    {
        return response()->json(['message' => __('plan_image.changed_elsewhere')], 409);
    }
}
