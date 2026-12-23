<?php

namespace App\Products\Reading;

use App\Products\ProductValues;

/**
 * Finds the size of a product in text, such as `200 × 90 × 80 cm`,
 * `W 200 D 90 H 80` or `Width: 200 cm`. All sizes are whole millimetres.
 *
 * It says only what the text says. Numbers without labels are returned for the
 * user to assign, because every shop has its own order.
 *
 * @phpstan-type Found array{
 *     sizes: array<string, int>,
 *     assign: array{axes: list<string>, sizes: list<int>}|null,
 *     isUnitAssumed: bool,
 *     hasSeveral: bool,
 * }
 */
final class SizeText
{
    public const array AXES = ['width', 'depth', 'height'];

    private const array WORDS = [
        'width' => 'width|breadth|breite|largura|largeur|ancho|anchura|larghezza|breedte|bredd',
        'depth' => 'depth|tiefe|profundidade|profondeur|profundidad|fondo|profondità|diepte|djup',
        'height' => 'height|höhe|altura|hauteur|alto|altezza|hoogte|höjd',
        'length' => 'length|länge|comprimento|longueur|largo|lunghezza|lengte|längd',
    ];

    private const array LETTERS = [
        'w' => 'width', 'b' => 'width',
        'd' => 'depth', 't' => 'depth', 'p' => 'depth',
        'h' => 'height', 'a' => 'height',
        'l' => 'length', 'c' => 'length',
    ];

    private const string NUMBER = '\d{1,5}(?:[.,]\d{1,3})?';

    private const string UNIT = '(?:mm|cm|inches|inch|in|m|["″”]|\'\')';

    private const string TIMES = '\s*(?:[x×✕✖*]|by)\s*';

    /** What the box measures is not what the product measures. */
    private const string PACKAGING = '/packag|packing|parcel|carton|shipping|boxed|verpackung|paket|embalagem|embalaje|emballage|colis|imballo/iu';

    private const int MAX_MATCHES = 200;

    private const array MILLIMETRES = ['mm' => 1, 'cm' => 10, 'm' => 1000, 'in' => 25.4];

    /**
     * @param  bool  $mayAssumeUnit  read labelled numbers without a unit as metric
     * @return Found|null
     */
    public static function find(string $text, bool $mayAssumeUnit = true): ?array
    {
        return self::labelledTogether($text, $mayAssumeUnit)
            ?? self::labelledApart($text)
            ?? self::unlabelled($text);
    }

    /** The axis a word alone stands for, such as `Width` or `Breite (cm)`. */
    public static function axis(string $label): ?string
    {
        foreach (self::WORDS as $axis => $words) {
            if (preg_match("/^(?:overall |total |product )?(?:{$words})(?:\\s*\\(.*\\))?\\s*:?$/iu", trim($label)) === 1) {
                return $axis;
            }
        }

        return null;
    }

    /** A length of one number and a unit, in whole millimetres. */
    public static function length(string $text, string $unit = ''): ?int
    {
        if (preg_match('/^\s*('.self::NUMBER.')\s*('.self::UNIT.')?\s*$/iu', $text, $match) !== 1) {
            return null;
        }

        $unit = self::unit($match[2] ?? '') ?? self::unit($unit);

        return $unit === null ? null : self::millimetres($match[1], $unit);
    }

    /** The unit in a text such as `cm`, `CMT` or `Width (cm)`. */
    public static function unit(string $text): ?string
    {
        $text = strtolower(trim($text));

        if (preg_match('/\((mm|cm|m|in)\)/', $text, $match) === 1) {
            return $match[1];
        }

        return match ($text) {
            'mm', 'mmt', 'millimeter', 'millimetre', 'millimeters', 'millimetres' => 'mm',
            'cm', 'cmt', 'centimeter', 'centimetre', 'centimeters', 'centimetres' => 'cm',
            'm', 'mtr', 'meter', 'metre', 'meters', 'metres' => 'm',
            'in', 'inh', 'inch', 'inches', '"', '″', '”', "''" => 'in',
            default => null,
        };
    }

    /**
     * Say which number is which when the labels leave a doubt. A length beside
     * a depth is the width. A length beside a width can be either of the two.
     *
     * @param  array<string, int>  $sizes  by axis, also `length`
     * @return array{sizes: array<string, int>, assign: array{axes: list<string>, sizes: list<int>}|null}
     */
    public static function settle(array $sizes): array
    {
        $length = $sizes['length'] ?? null;
        $width = $sizes['width'] ?? null;
        unset($sizes['length']);

        if ($length === null || ($width !== null && isset($sizes['depth']))) {
            return ['sizes' => $sizes, 'assign' => null];
        }

        if ($width === null) {
            return ['sizes' => isset($sizes['depth']) ? ['width' => $length, ...$sizes] : $sizes, 'assign' => null];
        }

        unset($sizes['width']);

        return ['sizes' => $sizes, 'assign' => ['axes' => ['width', 'depth'], 'sizes' => [$length, $width]]];
    }

    /**
     * `W 200 D 90 H 80 cm`, `200W x 90D x 80H` or `(B x T x H): 200 x 90 x 80 cm`.
     *
     * @return Found|null
     */
    private static function labelledTogether(string $text, bool $mayAssumeUnit): ?array
    {
        $label = '('.implode('|', self::WORDS).'|['.implode('', array_keys(self::LETTERS)).'])';
        $number = '('.self::NUMBER.')';
        $unit = '('.self::UNIT.')?';
        $between = '\s*(?:[x×✕✖*,;\/|]|by)?\s*';
        $times = '\s*[x×✕✖*\/]\s*';

        $before = "{$label}\\s*[.:=]?\\s*{$number}\\s*{$unit}";
        $after = "{$number}\\s*{$unit}\\s*\\(?{$label}(?![\\p{L}\\p{N}])\\)?";
        $plain = "{$number}\\s*{$unit}";

        // Which group holds what: labels, numbers, units.
        $patterns = [
            ["(?<![\\p{L}\\p{N}]){$before}{$between}{$before}{$between}{$before}(?![\\p{L}\\p{N}])", [1, 4, 7], [2, 5, 8], [3, 6, 9]],
            ["(?<![\\p{L}\\p{N}.,]){$after}{$between}{$after}{$between}{$after}", [3, 6, 9], [1, 4, 7], [2, 5, 8]],
            ["(?<![\\p{L}\\p{N}]){$label}{$times}{$label}{$times}{$label}(?![\\p{L}\\p{N}])\\D{0,25}?{$plain}{$times}{$plain}{$times}{$plain}(?![\\p{L}\\p{N}])", [1, 2, 3], [4, 6, 8], [5, 7, 9]],
        ];

        $found = [];

        foreach ($patterns as [$pattern, $labels, $numbers, $units]) {
            foreach (self::matches($pattern, $text) as $at => $match) {
                $axes = array_map(fn (int $group): string => self::axisOf((string) $match[$group]), $labels);

                // Portuguese shops write C × L × A, where L is the width.
                if (in_array('c', array_map(fn (int $group): string => strtolower((string) $match[$group]), $labels), true)) {
                    $axes = array_map(fn (int $group, string $axis): string => strtolower((string) $match[$group]) === 'l' ? 'width' : $axis, $labels, $axes);
                }

                if (count(array_unique($axes)) < 3) {
                    continue;
                }

                $values = array_map(fn (int $group): string => (string) $match[$group], $numbers);
                $stated = array_map(fn (int $group): ?string => self::unit((string) $match[$group]), $units);

                // `200W x 90D x 80H cm`
                if (array_filter($stated) === [] && preg_match('/^\s*(mm|cm|m|in|inches)\b/iu', mb_strcut($text, $at + strlen((string) $match[0]), 12), $after) === 1) {
                    $stated[2] = self::unit($after[1]);
                }

                // `Dimensions in cm:` or `(cm)` around the numbers.
                if (array_filter($stated) === [] && preg_match('/(?:\bin\s+|[(\[]\s*)(mm|cm|m|inches)\b/iu', mb_strcut($text, max(0, $at - 60), min($at, 60)).$match[0], $around) === 1) {
                    $stated[2] = self::unit($around[1]);
                }

                $isAssumed = array_filter($stated) === [];

                if ($isAssumed && ! $mayAssumeUnit) {
                    continue;
                }

                // No furniture is 4 metres in centimetres and none that is
                // sold is only 40 centimetres in all directions.
                $guess = max(array_map(fn (string $value): float => (float) strtr($value, ',', '.'), $values)) > 400 ? 'mm' : 'cm';
                $sizes = self::convert($values, $isAssumed ? [$guess, $guess, $guess] : $stated);

                if ($sizes !== null) {
                    $found[$at] = [...self::settle(array_combine($axes, $sizes)), 'isUnitAssumed' => $isAssumed];
                }
            }
        }

        return self::first($found);
    }

    /**
     * `Width: 200 cm`, each on its own line or in its own sentence. Only labels
     * at the start count, so that a seat width is not taken for the width.
     *
     * @return Found|null
     */
    private static function labelledApart(string $text): ?array
    {
        $words = implode('|', self::WORDS);
        $pattern = "(?:^|[\\n.;,•|]|\\boverall|\\btotal)[^\\S\\n]*({$words})\\s*(?:\\((mm|cm|m|in)\\))?\\s*[:=–-]?\\s*(".self::NUMBER.')\s*('.self::UNIT.')?(?![\p{L}\p{N}]|\s*[-–]\s*\d)';

        $groups = [];
        $last = null;

        foreach (self::matches($pattern, $text) as $at => $match) {
            $axis = self::axisOf((string) $match[1]);
            $size = self::length((string) $match[3], (string) ($match[4] ?? $match[2]));

            if ($size === null) {
                continue;
            }

            // A label that comes again, or much later, is about something else.
            if ($last === null || $at - $last > 400 || isset($groups[count($groups) - 1][$axis])) {
                $groups[] = [];
            }

            $groups[count($groups) - 1][$axis] = $size;
            $last = $at;
        }

        if ($groups === []) {
            return null;
        }

        $most = max(array_map(count(...), $groups));
        $complete = array_values(array_filter($groups, fn (array $group): bool => count($group) === $most));
        $settled = self::settle($complete[0]);

        return $settled['sizes'] === [] && $settled['assign'] === null ? null : [
            ...$settled,
            'isUnitAssumed' => false,
            'hasSeveral' => count(array_unique($complete, SORT_REGULAR)) > 1,
        ];
    }

    /**
     * `200 × 90 × 80 cm`.
     *
     * @return Found|null
     */
    private static function unlabelled(string $text): ?array
    {
        $plain = '('.self::NUMBER.')\s*('.self::UNIT.')?';
        $times = self::TIMES;
        $found = [];

        foreach (self::matches("(?<![\\p{N}.,]|[x×]\\s){$plain}{$times}{$plain}{$times}{$plain}(?![\\p{L}\\p{N}]|\\s*[x×]\\s*\\d)", $text) as $at => $match) {
            $sizes = self::convert(
                [(string) $match[1], (string) $match[3], (string) $match[5]],
                [self::unit((string) $match[2]), self::unit((string) $match[4]), self::unit((string) $match[6])],
            );

            if ($sizes !== null) {
                $found[$at] = ['sizes' => [], 'assign' => ['axes' => self::AXES, 'sizes' => $sizes], 'isUnitAssumed' => false];
            }
        }

        return self::first($found);
    }

    /**
     * @param  array<int, array{sizes: array<string, int>, assign: array{axes: list<string>, sizes: list<int>}|null, isUnitAssumed: bool}>  $found  by place in the text
     * @return Found|null
     */
    private static function first(array $found): ?array
    {
        if ($found === []) {
            return null;
        }

        ksort($found);
        $first = array_first($found);
        $values = fn (array $size): array => collect([...$size['sizes'], ...($size['assign']['sizes'] ?? [])])->sort()->values()->all();

        return [...$first, 'hasSeveral' => count(array_unique(array_map($values, $found), SORT_REGULAR)) > 1];
    }

    /**
     * The matches by their place, without those about packaging.
     *
     * @return array<int, array<int, string|null>>
     */
    private static function matches(string $pattern, string $text): array
    {
        $found = [];
        $from = 0;

        // One by one, because a page can hold more matches than fit in memory.
        // A text that is too hard to search ends this too.
        for ($i = 0; $i < self::MAX_MATCHES && preg_match("/{$pattern}/imu", $text, $match, PREG_OFFSET_CAPTURE | PREG_UNMATCHED_AS_NULL, $from) === 1; $i++) {
            $at = $match[0][1];
            $from = $at + strlen($match[0][0]);

            if (preg_match(self::PACKAGING, mb_strcut($text, max(0, $at - 60), min($at, 60))) !== 1) {
                $found[$at] = array_map(fn (array $group): ?string => $group[0], $match);
            }
        }

        return $found;
    }

    private static function axisOf(string $label): string
    {
        return self::LETTERS[strtolower($label)] ?? self::axis($label) ?? '';
    }

    /**
     * A number without a unit has the unit of the next one that has it.
     *
     * @param  list<string>  $values
     * @param  list<string|null>  $units
     * @return list<int>|null
     */
    private static function convert(array $values, array $units): ?array
    {
        $sizes = [];
        $unit = null;

        foreach (array_reverse($values, true) as $i => $value) {
            $unit = $units[$i] ?? $unit ?? array_first(array_filter($units));
            $size = $unit === null ? null : self::millimetres($value, $unit);

            if ($size === null) {
                return null;
            }

            array_unshift($sizes, $size);
        }

        return $sizes;
    }

    private static function millimetres(string $number, string $unit): ?int
    {
        // `1.200 mm` and `1,200 mm` are 1200, `1.200 m` is too.
        if (preg_match('/^\d+[.,]\d{3}$/', $number) === 1 && $unit !== 'm') {
            if ($unit !== 'mm') {
                return null;
            }

            $number = strtr($number, [',' => '', '.' => '']);
        }

        return ProductValues::size((int) round((float) strtr($number, ',', '.') * self::MILLIMETRES[$unit]));
    }
}
