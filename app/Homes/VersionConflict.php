<?php

namespace App\Homes;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * The stored document is not the version the save started from.
 */
final class VersionConflict extends RuntimeException
{
    public function __construct(public readonly int $storedVersion)
    {
        parent::__construct('The home was changed elsewhere.');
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
        return response()->json([
            'message' => __('editor.conflict_text'),
            'version' => $this->storedVersion,
        ], 409);
    }
}
