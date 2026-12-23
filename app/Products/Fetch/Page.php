<?php

namespace App\Products\Fetch;

final readonly class Page
{
    public function __construct(
        /** Where the page was found, after redirects. */
        public string $url,
        public string $body,
        public ?string $charset,
    ) {}
}
