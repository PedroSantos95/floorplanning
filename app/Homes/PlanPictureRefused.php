<?php

namespace App\Homes;

use RuntimeException;

/**
 * An uploaded file is not a picture that can lie under a plan.
 */
final class PlanPictureRefused extends RuntimeException
{
    /**
     * @param  'too_large'|'not_an_image'|'too_many_pixels'  $reason
     */
    public function __construct(string $reason)
    {
        parent::__construct(__("plan_image.{$reason}", [
            'size' => intdiv(Limits::count('planImageBytes'), 1024 * 1024),
            'pixels' => intdiv(Limits::count('planImagePixels'), 1_000_000),
        ]));
    }
}
