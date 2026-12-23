<?php

namespace App\Homes;

use Illuminate\Support\Facades\File;
use InvalidArgumentException;

/**
 * The upper and lower limits of a home, read from the file the editor reads
 * too, so that the browser and the server never disagree.
 */
final class Limits
{
    /** @var array<string, int|array{min: int|float, max: int|float}>|null */
    private static ?array $limits = null;

    /**
     * How many entries a list may hold, or how many bytes a save may have.
     */
    public static function count(string $name): int
    {
        $limit = self::all()[$name] ?? null;

        return is_int($limit) ? $limit : throw new InvalidArgumentException("[{$name}] is not a count in limits.json.");
    }

    /**
     * Rules for a required length or coordinate in whole millimetres.
     *
     * @return list<string>
     */
    public static function millimetres(string $name): array
    {
        return ['required', 'integer:strict', self::between($name)];
    }

    /**
     * The rule that a number lies in a range.
     */
    public static function between(string $name): string
    {
        [$min, $max] = self::range($name);

        return "between:{$min},{$max}";
    }

    /**
     * @return array{int|float, int|float}
     */
    public static function range(string $name): array
    {
        $limit = self::all()[$name] ?? null;

        if (! is_array($limit)) {
            throw new InvalidArgumentException("[{$name}] is not a range in limits.json.");
        }

        return [$limit['min'], $limit['max']];
    }

    /**
     * @return array<string, int|array{min: int|float, max: int|float}>
     */
    private static function all(): array
    {
        return self::$limits ??= File::json(resource_path('js/editor/model/limits.json'), JSON_THROW_ON_ERROR);
    }
}
