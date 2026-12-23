<?php

namespace App\Ai;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * No call was started. A controller can let this pass: the browser gets the
 * message with status 409.
 */
final class AiRefused extends RuntimeException
{
    public static function notConnected(): self
    {
        return new self(__('ai.not_connected'));
    }

    public static function busy(): self
    {
        return new self(__('ai.busy'));
    }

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
