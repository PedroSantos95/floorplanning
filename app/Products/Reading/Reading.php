<?php

namespace App\Products\Reading;

/**
 * What a page says about its product.
 */
final readonly class Reading
{
    /**
     * @param  array<string, mixed>  $values  by the names in ProductValues. The price is the amount and the currency, the photo is its address
     * @param  array<string, string>  $sources  where each value was found
     * @param  array{axes: list<string>, sizes: list<int>}|null  $assign  sizes without a clear label
     * @param  list<string>  $notes  what the user should know about the values
     * @param  string  $excerpt  the text around the product's details
     */
    public function __construct(
        public array $values,
        public array $sources,
        public ?array $assign,
        public array $notes,
        public string $excerpt,
    ) {}
}
