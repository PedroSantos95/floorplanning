<?php

namespace App\Products;

use App\Homes\Limits;
use App\Products\Reading\HtmlPage;

/**
 * What can be known about a product, and where a value can come from.
 */
final class ProductValues
{
    /** Every value with a source of its own. A price includes its currency. */
    public const array NAMES = ['name', 'price', 'width', 'depth', 'height', 'colour', 'category', 'photo'];

    public const string FROM_STRUCTURED_DATA = 'structured';

    public const string FROM_TAGS = 'tags';

    public const string FROM_TEXT = 'text';

    public const string FROM_AI = 'ai';

    /** The user typed the value or uploaded the photo. */
    public const string FROM_USER = 'typed';

    /** A size that an item can have, or nothing. */
    public static function size(int $millimetres): ?int
    {
        [$min, $max] = Limits::range('itemSize');

        return $millimetres >= $min && $millimetres <= $max ? $millimetres : null;
    }

    /** One line of text that fits its column, or nothing. */
    public static function text(mixed $value, string $limit): ?string
    {
        if (! is_scalar($value)) {
            return null;
        }

        // Shops often encode the text in their data twice.
        $text = HtmlPage::clean(strip_tags(html_entity_decode((string) $value, ENT_QUOTES | ENT_HTML5)));
        $text = trim(mb_substr($text, 0, Limits::count($limit)));

        return $text === '' ? null : $text;
    }
}
