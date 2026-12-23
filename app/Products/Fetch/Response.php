<?php

namespace App\Products\Fetch;

final readonly class Response
{
    /**
     * @param  array<string, string>  $headers  by lower case name
     */
    public function __construct(
        public int $status,
        public array $headers,
        public string $body = '',
    ) {}
}
