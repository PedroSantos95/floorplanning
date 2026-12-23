<?php

namespace App\Products;

use App\Ai\AiRequest;
use App\Homes\Limits;

/**
 * The question to the AI when a page does not say the size clearly. The same
 * page gives the same question, so it is asked once.
 */
final class SizeQuestion
{
    /** The categories of the library, as in `resources/library/catalogue.json`. */
    public const array CATEGORIES = [
        'sofa', 'armchair', 'chair', 'bed', 'dining-table', 'coffee-table', 'desk', 'wardrobe', 'shelf', 'tv-unit',
        'floor-lamp', 'table-lamp', 'ceiling-lamp', 'fridge', 'oven', 'washing-machine', 'plant', 'rug', 'other',
    ];

    private const string PROMPT = <<<'TEXT'
        The material is text from the web page of one product in a shop. Find the size of the assembled product.

        - Give width, depth and height in whole millimetres. Convert other units.
        - Width runs from left to right for someone who stands in front of the product, depth from front to back, height from the floor up.
        - For a round product the diameter is both the width and the depth.
        - Use null for a size that the text does not state. Never estimate one from the kind of product.
        - Leave out the size of the packaging, of parts such as the seat, and of other products.
        - Choose the category that fits the product best, or "other".
        TEXT;

    public static function about(string $pageText): AiRequest
    {
        [$min, $max] = Limits::range('itemSize');
        $size = ['type' => ['integer', 'null'], 'minimum' => $min, 'maximum' => $max];

        return new AiRequest(
            purpose: 'product-size',
            prompt: self::PROMPT,
            shape: [
                'type' => 'object',
                'additionalProperties' => false,
                'required' => ['width', 'depth', 'height', 'category'],
                'properties' => [
                    'width' => $size,
                    'depth' => $size,
                    'height' => $size,
                    'category' => ['type' => 'string', 'enum' => self::CATEGORIES],
                ],
            ],
            material: $pageText,
        );
    }
}
