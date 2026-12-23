<?php

namespace App\Products\Fetch;

use App\Products\ReadFailure;
use RuntimeException;

class FetchFailed extends RuntimeException
{
    public function __construct(public readonly ReadFailure $reason)
    {
        parent::__construct($reason->value);
    }
}
