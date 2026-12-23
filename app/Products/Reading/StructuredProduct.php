<?php

namespace App\Products\Reading;

use App\Products\Money;

/**
 * Finds the product of a page in its schema.org data, and reads its values.
 */
final class StructuredProduct
{
    private const array PRODUCT_TYPES = ['product', 'productgroup', 'productmodel', 'individualproduct', 'someproducts'];

    /** Prices that the visitor does not pay. */
    private const array OTHER_PRICES = ['listprice', 'strikethroughprice', 'msrp', 'srp', 'regularprice'];

    /** @param  array<mixed>  $data */
    private function __construct(public readonly array $data, private readonly string $url) {}

    public static function of(HtmlPage $page, string $url): ?self
    {
        $products = [];

        foreach ($page->json as $json) {
            // Some shops put a comment or a line break where JSON has none.
            $json = preg_replace(['/^\s*(?:<!--|\/\*.*?\*\/|<!\[CDATA\[)/s', '/(?:-->|\]\]>)\s*;?\s*$/', '/[\x00-\x1f]+/'], ['', '', ' '], mb_scrub($json)) ?? '';
            $data = json_decode(trim($json, " \t\n\r;"), true, 64);

            if (is_array($data)) {
                self::collect($data, $products);
            }
        }

        self::collect($page->items, $products);

        if ($products === []) {
            return null;
        }

        // A page can also list related products. The page's own comes first,
        // or says that this is its address.
        $own = array_find($products, fn (array $product): bool => self::isAt($product, $url)) ?? $products[0];

        return new self(self::withVariant($own, $url), $url);
    }

    /** @return array{int, string}|null the amount in minor units, and the currency */
    public function price(): ?array
    {
        $offers = self::listOf($this->data['offers'] ?? null);
        $own = array_values(array_filter($offers, fn (mixed $offer): bool => is_array($offer) && self::isAt($offer, $this->url)));
        $prices = [];

        foreach (count($own) === 1 ? $own : $offers as $offer) {
            if (is_array($offer)) {
                $prices = [...$prices, ...self::pricesOf($offer)];
            }
        }

        // Several prices are those of several variants. Nobody knows which one
        // the user means.
        $prices = array_values(array_unique($prices, SORT_REGULAR));

        return count($prices) === 1 ? $prices[0] : null;
    }

    /** @return array<string, int> millimetres by axis, also `length` */
    public function sizes(): array
    {
        $sizes = [];

        foreach (['width', 'depth', 'height'] as $axis) {
            $sizes[$axis] = self::measure($this->data[$axis] ?? null);
        }

        foreach (self::listOf($this->data['additionalProperty'] ?? null) as $property) {
            $label = is_array($property) ? $property['name'] ?? null : null;
            $axis = is_string($label) ? SizeText::axis($label) : null;

            if ($axis !== null) {
                $sizes[$axis] ??= self::measure($property, (string) SizeText::unit($label));
            }
        }

        return array_filter($sizes, is_int(...));
    }

    public function photo(): ?string
    {
        foreach (self::listOf($this->data['image'] ?? null) as $image) {
            $url = is_array($image) ? $image['contentUrl'] ?? $image['url'] ?? null : $image;

            if (is_string($url) && trim($url) !== '') {
                return $url;
            }
        }

        return null;
    }

    /** The first text of a value that can be a text, a thing or a list. */
    public function text(string $key): ?string
    {
        foreach (self::listOf($this->data[$key] ?? null) as $value) {
            $text = is_array($value) ? $value['name'] ?? null : $value;

            if (is_string($text) && trim($text) !== '') {
                return $text;
            }
        }

        return null;
    }

    /**
     * @param  array<mixed>  $data
     * @param  list<array<mixed>>  $products
     */
    private static function collect(array $data, array &$products): void
    {
        if (array_is_list($data)) {
            foreach ($data as $entry) {
                if (is_array($entry)) {
                    self::collect($entry, $products);
                }
            }

            return;
        }

        if (self::isProduct($data)) {
            $products[] = $data;

            return;
        }

        foreach (['@graph', 'mainEntity', 'mainEntityOfPage'] as $key) {
            if (is_array($data[$key] ?? null)) {
                self::collect($data[$key], $products);
            }
        }
    }

    /** @param  array<mixed>  $data */
    private static function isProduct(array $data): bool
    {
        foreach (self::listOf($data['@type'] ?? null) as $type) {
            if (is_string($type) && in_array(strtolower(basename($type)), self::PRODUCT_TYPES, true)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Of a product with variants, take the one at this address. Without it,
     * keep only what all variants have in common.
     *
     * @param  array<mixed>  $product
     * @return array<mixed>
     */
    private static function withVariant(array $product, string $url): array
    {
        $variants = array_values(array_filter(self::listOf($product['hasVariant'] ?? null), is_array(...)));

        if ($variants === []) {
            return $product;
        }

        $own = array_find($variants, fn (array $variant): bool => self::isAt($variant, $url));

        if ($own !== null) {
            return [...$product, ...$own];
        }

        $shared = array_filter(
            $variants[0],
            fn (mixed $value, string|int $key): bool => array_all($variants, fn (array $variant): bool => ($variant[$key] ?? null) === $value),
            ARRAY_FILTER_USE_BOTH,
        );

        // The offers differ in their address, so compare their prices.
        return [...$shared, 'offers' => array_merge(...array_map(fn (array $variant): array => self::listOf($variant['offers'] ?? null), $variants)), ...$product];
    }

    /** @param  array<mixed>  $data */
    private static function isAt(array $data, string $url): bool
    {
        $own = $data['url'] ?? $data['@id'] ?? null;

        if (! is_string($own) || trim($own) === '') {
            return false;
        }

        $key = fn (string $address): string => rtrim(preg_replace('~^(?:https?:)?//[^/]*|#.*$~i', '', trim($address)) ?? '', '/');

        return $key($own) !== '' && $key($own) === $key($url);
    }

    /**
     * @param  array<mixed>  $offer
     * @return list<array{int, string}>
     */
    private static function pricesOf(array $offer): array
    {
        $low = $offer['lowPrice'] ?? null;

        if (isset($offer['price']) || $low !== null) {
            $isRange = ! isset($offer['price']) && isset($offer['highPrice']) && (string) json_encode($offer['highPrice']) !== (string) json_encode($low);
            $price = $isRange ? null : self::money($offer['price'] ?? $low, $offer['priceCurrency'] ?? null);

            if ($price !== null) {
                return [$price];
            }
        }

        $prices = [];

        foreach ([...self::listOf($offer['priceSpecification'] ?? null), ...self::listOf($offer['offers'] ?? null)] as $part) {
            if (! is_array($part) || isset($part['validForMemberTier'])) {
                continue;
            }

            $type = $part['priceType'] ?? '';

            if (is_string($type) && in_array(strtolower(basename($type)), self::OTHER_PRICES, true)) {
                continue;
            }

            $price = self::money($part['price'] ?? null, $part['priceCurrency'] ?? $offer['priceCurrency'] ?? null);

            if ($price !== null) {
                $prices[] = $price;
            }
        }

        return $prices;
    }

    /** @return array{int, string}|null */
    private static function money(mixed $amount, mixed $currency): ?array
    {
        $code = is_string($currency) ? Money::currency($currency) : null;
        $price = $code !== null && (is_string($amount) || is_int($amount) || is_float($amount)) ? Money::parse($amount, $code) : null;

        return $price === null ? null : [$price, $code];
    }

    /** A length with a unit. Without a unit it says nothing. */
    private static function measure(mixed $value, string $unit = ''): ?int
    {
        $value = self::listOf($value)[0] ?? null;

        if (is_array($value)) {
            foreach (['unitCode', 'unitText'] as $key) {
                $stated = $value[$key] ?? null;
                $unit = (is_string($stated) ? SizeText::unit($stated) : null) ?? $unit;
            }

            $value = $value['value'] ?? $value['name'] ?? null;
        }

        return is_scalar($value) ? SizeText::length((string) $value, $unit) : null;
    }

    /** @return list<mixed> */
    private static function listOf(mixed $value): array
    {
        return match (true) {
            $value === null => [],
            is_array($value) && array_is_list($value) => $value,
            default => [$value],
        };
    }
}
