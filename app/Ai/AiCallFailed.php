<?php

namespace App\Ai;

use RuntimeException;

/**
 * A provider got no usable answer. The message is for the log, the reason for
 * the user.
 */
final class AiCallFailed extends RuntimeException
{
    public function __construct(public readonly AiFailure $reason, string $message = '')
    {
        parent::__construct($message !== '' ? $message : $reason->value);
    }
}
