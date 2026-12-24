<?php

namespace App\Products;

use Illuminate\Support\Facades\File;
use Illuminate\Validation\Rule;

/**
 * Prices are whole minor units, such as cents, with a currency code. They are
 * read from text and never pass through a floating point number.
 */
final class Money
{
    public const int MAX = 99_999_999_999;

    /** @var array<string, int>|null */
    private static ?array $currencies = null;

    /**
     * The known currencies with their number of decimals, from the file the
     * editor reads too.
     *
     * @return array<string, int>
     */
    public static function currencies(): array
    {
        return self::$currencies ??= File::json(resource_path('js/editor/model/currencies.json'), JSON_THROW_ON_ERROR);
    }

    /**
     * A price and its currency in a request. One does not go without the other.
     *
     * @return array<string, list<mixed>>
     */
    public static function rules(): array
    {
        return [
            'price' => ['nullable', 'required_with:currency', 'integer', 'between:1,'.self::MAX],
            'currency' => ['nullable', 'required_with:price', 'string', Rule::in(array_keys(self::currencies()))],
        ];
    }

    public static function currency(string $text): ?string
    {
        $code = strtoupper(trim($text));

        return isset(self::currencies()[$code]) ? $code : null;
    }

    /**
     * Read `1299`, `1,299.00`, `1.299,00` or `€ 1 299,-`. Nothing when the text
     * can mean two amounts, when it is zero, or when it is a range.
     */
    public static function parse(string|int|float $amount, string $currency): ?int
    {
        // The shortest way to write a number is what the page had.
        $text = is_string($amount) ? $amount : (string) json_encode($amount);
        $decimals = self::currencies()[$currency] ?? null;

        if ($decimals === null || preg_match('/^[^\d.,-]*(\d[\d.,\s\x{a0}\x{202f}\'’]*)(?:[.,]?[-–—]{1,2})?[^\d]*$/u', trim($text), $match) !== 1) {
            return null;
        }

        $digits = preg_replace('/[\s\x{a0}\x{202f}\'’]/u', '', $match[1]) ?? '';
        $digits = rtrim($digits, '.,');

        [$whole, $fraction] = self::split($digits, $decimals) ?? [null, ''];

        if ($whole === null || strlen($whole) > 11) {
            return null;
        }

        $minor = (int) ($whole.str_pad($fraction, $decimals, '0'));

        return $minor > 0 && $minor <= self::MAX ? $minor : null;
    }

    /**
     * @return array{string, string}|null the digits before and after the decimal sign
     */
    private static function split(string $digits, int $decimals): ?array
    {
        // Groups of three, with a decimal part after the other sign.
        if (preg_match('/^(\d{1,3}(?:,\d{3})+)(?:\.(\d*))?$|^(\d{1,3}(?:\.\d{3})+)(?:,(\d*))?$/', $digits, $match, PREG_UNMATCHED_AS_NULL) === 1) {
            $whole = $match[1] ?? $match[3] ?? '';
            $fraction = $match[2] ?? $match[4] ?? '';

            // `1.299` with a currency of three decimals can be both.
            if ($fraction === '' && $decimals === 3 && preg_match_all('/[.,]/', $whole) === 1) {
                return null;
            }

            $whole = str_replace([',', '.'], '', $whole);
        } elseif (preg_match('/^(\d+)(?:[.,](\d+))?$/', $digits, $match) === 1) {
            [$whole, $fraction] = [$match[1], $match[2] ?? ''];
        } else {
            return null;
        }

        $rest = substr($fraction, $decimals);

        // `499.0000` is an exact amount. `499.1234` is not.
        return trim($rest, '0') === '' ? [$whole, substr($fraction, 0, $decimals)] : null;
    }
}
