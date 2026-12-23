<?php

namespace App\Homes;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * A home cannot get another variant, or cannot lose this one. The message is
 * for the user.
 */
final class VariantRefused extends RuntimeException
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
        return response()->json(['message' => $this->getMessage()], 409);
    }
}
