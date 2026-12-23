<?php

namespace App\Products\Reading;

use App\Products\Money;
use App\Products\ProductValues;

/**
 * Reads a product from a web page: first the shop's structured data, then the
 * tags for sharing, then the text. A value that is not there stays empty.
 */
class PageReader
{
    /** The page does not say the unit, so its numbers were read as metric. */
    public const string UNIT_ASSUMED = 'unit_assumed';

    /** The page names more than one size, and this is the first. */
    public const string SEVERAL_SIZES = 'several_sizes';

    private const int MAX_EXCERPT = 6000;

    /**
     * @return Reading|null when the page does not describe a product
     */
    public function read(string $html, string $url, ?string $charset = null): ?Reading
    {
        $page = new HtmlPage($html, $charset);
        $product = StructuredProduct::of($page, $url);
        $values = [];
        $sources = [];

        $add = function (string $name, mixed $value, string $source) use (&$values, &$sources): void {
            if ($value !== null && ! isset($values[$name])) {
                $values[$name] = $value;
                $sources[$name] = $source;
            }
        };

        $meta = fn (string ...$names): ?string => array_first(array_filter(array_map(fn (string $name): string => $page->meta[$name] ?? '', $names), fn (string $value): bool => $value !== ''));
        $tagCurrency = Money::currency($meta('product:price:currency', 'og:price:currency', 'product:sale_price:currency') ?? '');
        $tagPrice = $tagCurrency === null ? null : Money::parse($meta('product:sale_price:amount', 'product:price:amount', 'og:price:amount') ?? '', $tagCurrency);

        $add('name', ProductValues::text($product?->text('name'), 'productName'), ProductValues::FROM_STRUCTURED_DATA);
        $add('name', ProductValues::text($meta('og:title', 'twitter:title'), 'productName'), ProductValues::FROM_TAGS);
        $add('name', ProductValues::text($page->heading, 'productName'), ProductValues::FROM_TEXT);
        $add('name', ProductValues::text($page->title, 'productName'), ProductValues::FROM_TEXT);
        $add('price', $product?->price(), ProductValues::FROM_STRUCTURED_DATA);
        $add('price', $tagPrice === null ? null : [$tagPrice, $tagCurrency], ProductValues::FROM_TAGS);
        $add('colour', ProductValues::text($product?->text('color'), 'productText'), ProductValues::FROM_STRUCTURED_DATA);
        $add('colour', ProductValues::text($meta('product:color', 'og:color'), 'productText'), ProductValues::FROM_TAGS);
        $add('category', ProductValues::text($product?->text('category'), 'productText'), ProductValues::FROM_STRUCTURED_DATA);
        $add('category', ProductValues::text($meta('product:category', 'og:product:category'), 'productText'), ProductValues::FROM_TAGS);
        $add('category', ProductValues::text($this->breadcrumb($page, $values['name'] ?? ''), 'productText'), ProductValues::FROM_STRUCTURED_DATA);
        $add('photo', $product?->photo(), ProductValues::FROM_STRUCTURED_DATA);
        $add('photo', $meta('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'), ProductValues::FROM_TAGS);

        $known = SizeText::settle($product?->sizes() ?? []);

        foreach ($known['sizes'] as $axis => $size) {
            $add($axis, $size, ProductValues::FROM_STRUCTURED_DATA);
        }

        // What describes the product itself comes before the rest of the page.
        $text = implode("\n", array_filter([
            $product?->text('name'),
            ProductValues::text($product?->text('size'), 'productText'),
            strip_tags(html_entity_decode($product?->text('description') ?? '', ENT_QUOTES | ENT_HTML5)),
            $meta('og:title'),
            $meta('og:description', 'description', 'twitter:description'),
            $page->text,
        ]));

        $assign = $known['assign'];
        $notes = [];
        $missing = array_diff(SizeText::AXES, array_keys($known['sizes']));

        if ($missing !== [] && $assign === null) {
            // A shop that sells in dollars may mean inches.
            $found = SizeText::find($text, ($values['price'][1] ?? null) !== 'USD');

            foreach ($found['sizes'] ?? [] as $axis => $size) {
                $add($axis, $size, ProductValues::FROM_TEXT);
            }

            // Numbers without labels fit only when nothing is known yet.
            if ($known['sizes'] === [] || count($found['assign']['axes'] ?? []) < 3) {
                $assign = $found['assign'] ?? null;
            }

            $notes = array_keys(array_filter([
                self::UNIT_ASSUMED => $found['isUnitAssumed'] ?? false,
                self::SEVERAL_SIZES => $found['hasSeveral'] ?? false,
            ]));
        }

        if ($assign !== null && array_intersect($assign['axes'], array_keys($values)) !== []) {
            $assign = null;
        }

        // Every page has a title. One without anything else, such as a page
        // that asks whether the visitor is a robot, is not about a product.
        if ($product === null && $assign === null && array_intersect(['price', 'photo', ...SizeText::AXES], array_keys($values)) === []) {
            return null;
        }

        return new Reading($values, $sources, $assign, $notes, $this->excerpt($text));
    }

    /** The shop's own path to the product, such as `Living room > Sofas`. */
    private function breadcrumb(HtmlPage $page, string $name): ?string
    {
        foreach ($page->json as $json) {
            if (! str_contains($json, 'BreadcrumbList')) {
                continue;
            }

            $data = json_decode($json, true, 64);
            $lists = is_array($data) ? (array_is_list($data) ? $data : [$data, ...(is_array($data['@graph'] ?? null) ? $data['@graph'] : [])]) : [];

            foreach ($lists as $list) {
                if (! is_array($list) || ($list['@type'] ?? '') !== 'BreadcrumbList' || ! is_array($list['itemListElement'] ?? null)) {
                    continue;
                }

                $names = array_map(function (mixed $entry): string {
                    $text = is_array($entry) ? $entry['name'] ?? $entry['item']['name'] ?? '' : '';

                    return is_string($text) ? (string) ProductValues::text($text, 'productName') : '';
                }, $list['itemListElement']);

                $path = implode(' > ', array_filter($names, fn (string $entry): bool => $entry !== '' && $entry !== $name));

                if ($path !== '') {
                    return $path;
                }
            }
        }

        return null;
    }

    /**
     * The part of the text around the product's details: its start, and the
     * lines that speak of a size with those beside them.
     */
    private function excerpt(string $text): string
    {
        $lines = array_values(array_unique(array_map(trim(...), explode("\n", $text))));
        $keep = [];
        $length = 0;

        $isAboutSize = fn (string $line): bool => preg_match('/\d\s*(?:mm|cm|m|in|inch|inches|["″])\b|dimension|measure|\bsize|width|depth|height|length|breite|tiefe|höhe|maße|largura|altura|profund|medida/iu', $line) === 1;
        $about = array_keys(array_filter($lines, $isAboutSize));
        $order = [...range(0, 11), ...array_merge(...array_map(fn (int $i): array => range($i - 2, $i + 2), $about)), ...array_keys($lines)];

        foreach ($order as $i) {
            if (isset($keep[$i]) || ! isset($lines[$i])) {
                continue;
            }

            $line = mb_substr($lines[$i], 0, 1000);
            $length += mb_strlen($line) + 1;

            if ($length > self::MAX_EXCERPT) {
                break;
            }

            $keep[$i] = $line;
        }

        ksort($keep);

        return implode("\n", $keep);
    }
}
