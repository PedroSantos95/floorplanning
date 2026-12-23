<?php

namespace App\Products\Reading;

/**
 * Takes the parts of a web page that can describe a product out of its HTML.
 *
 * It goes through the text once and builds no document tree. PHP's own parser
 * needs minutes for a small page with many nested tags, and hundreds of times
 * the memory of the page, and anyone can put such a page on the internet.
 */
final class HtmlPage
{
    private const int MAX_TEXT = 200_000;

    private const int MAX_JSON = 1_000_000;

    private const int MAX_DEPTH = 500;

    private const int MAX_PROPERTIES = 500;

    private const array VOID = [
        'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
    ];

    /** The content of these is text, whatever it looks like. */
    private const array RAW = ['script', 'style', 'title', 'textarea', 'iframe', 'xmp', 'noembed', 'noframes'];

    /** Not part of what the page says about its product. */
    private const array SKIPPED = ['nav', 'footer', 'template', 'svg', 'noscript', 'select', 'dialog'];

    /** These stay in the line. All other tags start a new one. */
    private const array INLINE = [
        'a', 'abbr', 'b', 'bdi', 'bdo', 'cite', 'code', 'data', 'dd', 'del', 'em', 'font', 'i', 'img', 'ins', 'kbd', 'label',
        'mark', 'meta', 'q', 's', 'small', 'span', 'strong', 'sub', 'sup', 'td', 'th', 'time', 'u', 'var', 'wbr',
    ];

    /** @var list<string> the JSON-LD blocks */
    public private(set) array $json = [];

    /** @var array<string, string> the meta tags by lower case name, the first of each */
    public private(set) array $meta = [];

    /** @var list<array<string, mixed>> microdata, in the form of JSON-LD */
    public private(set) array $items = [];

    public private(set) string $title = '';

    public private(set) string $heading = '';

    /** What a visitor can read, with a line for every block. */
    public private(set) string $text = '';

    /** @var list<array{name: string, isSkipped: bool, property: string|null, item: array<string, mixed>|null, text: string}> */
    private array $open = [];

    /** @var array<string, int> how many tags of each name are open */
    private array $openByName = [];

    /** @var list<int> the places in `open` whose text is a value */
    private array $values = [];

    private int $skipped = 0;

    private int $jsonBytes = 0;

    private int $properties = 0;

    public function __construct(string $html, ?string $charset = null)
    {
        $this->scan($this->toUtf8($html, $charset));

        while ($this->open !== []) {
            $this->pop();
        }

        $this->title = self::clean($this->title);
        $this->heading = self::clean($this->heading);
        $this->text = trim(preg_replace(['/[^\S\n]+/u', '/ ?\n[ \n]*/'], [' ', "\n"], mb_scrub($this->text)) ?? '');
    }

    /** One line of plain text. */
    public static function clean(string $text): string
    {
        return trim(preg_replace('/[\s\p{Z}\p{Cc}]+/u', ' ', mb_scrub($text)) ?? '');
    }

    private function toUtf8(string $html, ?string $charset): string
    {
        if ($charset === null && preg_match('/<meta[^>]{0,200}charset\s*=\s*["\']?([\w.:-]+)/i', substr($html, 0, 4096), $match) === 1) {
            $charset = $match[1];
        }

        $charset = strtolower($charset ?? 'utf-8');

        // Browsers read these as Windows-1252 too.
        if (in_array($charset, ['iso-8859-1', 'latin1', 'us-ascii', 'ascii'], true)) {
            $charset = 'windows-1252';
        }

        if ($charset !== 'utf-8' && in_array($charset, array_map(strtolower(...), mb_list_encodings()), true)) {
            return (string) mb_convert_encoding($html, 'UTF-8', $charset);
        }

        return $html;
    }

    private function scan(string $html): void
    {
        $length = strlen($html);
        $at = 0;

        while ($at < $length) {
            $tag = strpos($html, '<', $at);
            $this->addText(substr($html, $at, ($tag === false ? $length : $tag) - $at));

            if ($tag === false) {
                return;
            }

            $next = $html[$tag + 1] ?? '';

            if ($next === '!' || $next === '?') {
                $isComment = substr($html, $tag, 4) === '<!--';
                $end = $isComment ? strpos($html, '-->', $tag + 4) : strpos($html, '>', $tag);

                if ($end === false) {
                    return;
                }

                $at = $end + ($isComment ? 3 : 1);

                continue;
            }

            $isEnd = $next === '/';
            $from = $tag + ($isEnd ? 2 : 1);

            if (! ctype_alpha($html[$from] ?? '')) {
                $this->addText('<');
                $at = $tag + 1;

                continue;
            }

            $size = strcspn($html, " \t\r\n\f/>", $from);
            $name = strtolower(substr($html, $from, min($size, 40)));
            [$attributes, $at] = $this->attributes($html, $from + $size, $length);

            if ($isEnd) {
                $this->close($name);

                continue;
            }

            $this->open($name, $attributes);

            if (in_array($name, self::RAW, true)) {
                $end = stripos($html, "</{$name}", $at);
                $this->raw($name, $attributes, substr($html, $at, ($end === false ? $length : $end) - $at));

                if ($end === false) {
                    return;
                }

                $at = $end;
            }
        }
    }

    /**
     * @return array{array<string, string>, int} the attributes, and where the tag ends
     */
    private function attributes(string $html, int $at, int $length): array
    {
        $attributes = [];

        while (true) {
            $at += strspn($html, " \t\r\n\f/", $at);

            if ($at >= $length) {
                return [$attributes, $length];
            }

            if ($html[$at] === '>') {
                return [$attributes, $at + 1];
            }

            // An attribute may start with `=`, so this always moves on.
            $size = 1 + strcspn($html, "= \t\r\n\f/>", $at + 1);
            $name = strtolower(substr($html, $at, min($size, 40)));
            $at += $size;
            $at += strspn($html, " \t\r\n\f", $at);
            $value = '';

            if (($html[$at] ?? '') === '=') {
                $at++;
                $at += strspn($html, " \t\r\n\f", $at);
                $quote = $html[$at] ?? '';

                if ($quote === '"' || $quote === "'") {
                    $end = strpos($html, $quote, $at + 1);

                    if ($end === false) {
                        return [$attributes, $length];
                    }

                    $value = substr($html, $at + 1, $end - $at - 1);
                    $at = $end + 1;
                } else {
                    $size = strcspn($html, " \t\r\n\f>", $at);
                    $value = substr($html, $at, $size);
                    $at += $size;
                }
            }

            if (count($attributes) < 50) {
                $attributes[$name] ??= self::decode(substr($value, 0, 10_000));
            }
        }
    }

    /**
     * @param  array<string, string>  $attributes
     */
    private function open(string $name, array $attributes): void
    {
        $this->newLine($name);

        if ($name === 'meta') {
            $key = strtolower($attributes['property'] ?? $attributes['name'] ?? '');

            if ($key !== '' && count($this->meta) < 500) {
                $this->meta[$key] ??= self::clean($attributes['content'] ?? '');
            }
        }

        $property = ($attributes['itemprop'] ?? '') !== '' ? $attributes['itemprop'] : null;
        $item = isset($attributes['itemscope'])
            ? ['@type' => basename(trim($attributes['itemtype'] ?? ''))]
            : null;

        // The value is in the tag itself, unless it is the text inside it.
        $value = $attributes['content'] ?? match ($name) {
            'a', 'link' => $attributes['href'] ?? null,
            'img', 'source' => $attributes['src'] ?? null,
            default => null,
        };

        if ($property !== null && $item === null && $value !== null) {
            $this->addProperty($property, $value);
            $property = null;
        }

        if (in_array($name, self::VOID, true)) {
            return;
        }

        // A new one of these ends the one before it.
        if (in_array($name, ['p', 'li', 'td', 'th', 'dt', 'dd', 'option'], true) && (array_last($this->open)['name'] ?? '') === $name) {
            $this->pop();
        }

        if (count($this->open) >= self::MAX_DEPTH) {
            return;
        }

        if ($property !== null && $item === null) {
            $this->values[] = count($this->open);
        }

        $isSkipped = in_array($name, self::SKIPPED, true) || isset($attributes['hidden']);
        $this->skipped += (int) $isSkipped;
        $this->openByName[$name] = ($this->openByName[$name] ?? 0) + 1;
        $this->open[] = ['name' => $name, 'isSkipped' => $isSkipped, 'property' => $property, 'item' => $item, 'text' => ''];
    }

    private function close(string $name): void
    {
        $this->newLine($name);

        // An end tag without a start says nothing.
        if (($this->openByName[$name] ?? 0) === 0) {
            return;
        }

        do {
            $closed = $this->pop();
        } while ($closed !== $name);
    }

    /** Close the innermost tag. */
    private function pop(): string
    {
        $tag = array_pop($this->open);

        if ($tag === null) {
            return '';
        }

        if (array_last($this->values) === count($this->open)) {
            array_pop($this->values);
        }

        $this->openByName[$tag['name']]--;
        $this->skipped -= (int) $tag['isSkipped'];

        if ($tag['property'] !== null) {
            $this->addProperty($tag['property'], $tag['item'] ?? self::clean($tag['text']));
        } elseif ($tag['item'] !== null) {
            $this->items[] = $tag['item'];
        }

        return $tag['name'];
    }

    /**
     * Add a value to the innermost item. A second value makes it a list.
     *
     * @param  string|array<string, mixed>  $value
     */
    private function addProperty(string $names, string|array $value): void
    {
        if (++$this->properties > self::MAX_PROPERTIES) {
            return;
        }

        for ($i = count($this->open) - 1; $i >= 0; $i--) {
            if ($this->open[$i]['item'] === null) {
                continue;
            }

            foreach (array_slice(preg_split('/\s+/', trim($names)) ?: [], 0, 5) as $name) {
                $known = $this->open[$i]['item'][$name] ?? null;
                $this->open[$i]['item'][$name] = match (true) {
                    $known === null => $value,
                    is_array($known) && array_is_list($known) => [...$known, $value],
                    default => [$known, $value],
                };
            }

            return;
        }
    }

    /**
     * @param  array<string, string>  $attributes
     */
    private function raw(string $name, array $attributes, string $content): void
    {
        if ($name === 'title' && $this->title === '' && $this->skipped === 0) {
            $this->title = self::decode(substr($content, 0, 1000));
        }

        $type = strtolower(trim($attributes['type'] ?? ''));

        if ($name === 'script' && str_starts_with($type, 'application/ld+json')
            && count($this->json) < 100 && $this->jsonBytes + strlen($content) <= self::MAX_JSON) {
            $this->json[] = $content;
            $this->jsonBytes += strlen($content);
        }
    }

    private function addText(string $raw): void
    {
        if ($raw === '' || $this->skipped > 0) {
            return;
        }

        $text = self::decode($raw);

        if (strlen($this->text) < self::MAX_TEXT) {
            $this->text .= preg_replace('/\s+/', ' ', $text);
        }

        if (($this->openByName['h1'] ?? 0) > 0 && strlen($this->heading) < 1000) {
            $this->heading .= $text;
        }

        $value = array_last($this->values);

        if ($value !== null && strlen($this->open[$value]['text']) < 5000) {
            $this->open[$value]['text'] .= $text;
        }
    }

    private function newLine(string $name): void
    {
        if ($this->skipped === 0 && strlen($this->text) < self::MAX_TEXT) {
            $this->text .= in_array($name, self::INLINE, true) ? (in_array($name, ['td', 'th', 'dd'], true) ? ' ' : '') : "\n";
        }
    }

    private static function decode(string $text): string
    {
        return html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    }
}
