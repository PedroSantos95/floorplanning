<?php

namespace App\Ai;

use InvalidArgumentException;
use stdClass;

/**
 * The fixed shape of an answer, written as JSON Schema. The AI gets the schema
 * and the answer is checked here again.
 *
 * Only the keywords below can be used. Any other one is refused when the shape
 * is made, so that no feature relies on a rule that nobody checks.
 */
final readonly class AnswerShape
{
    private const array KEYWORDS = [
        'type', 'enum', 'description',
        'properties', 'required', 'additionalProperties',
        'items', 'minItems', 'maxItems',
        'minimum', 'maximum',
        'minLength', 'maxLength', 'pattern',
    ];

    private const array TYPES = ['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'];

    /**
     * @param  array<string, mixed>  $schema  an object at the top
     */
    public function __construct(public array $schema)
    {
        if (($schema['type'] ?? null) !== 'object') {
            throw new InvalidArgumentException('An answer is an object at the top.');
        }

        self::checkSchema($schema, 'answer');
    }

    /**
     * What is wrong with an answer, or null when it has this shape.
     *
     * @param  mixed  $answer  decoded JSON with its objects as stdClass
     */
    public function problem(mixed $answer): ?string
    {
        return self::problemIn($answer, $this->schema, 'answer');
    }

    /**
     * @param  array<string, mixed>  $schema
     */
    private static function checkSchema(array $schema, string $path): void
    {
        $unknown = array_diff(array_keys($schema), self::KEYWORDS);

        if ($unknown !== []) {
            throw new InvalidArgumentException("{$path} uses [".implode(', ', $unknown).'], which is not checked.');
        }

        if (! isset($schema['type']) && ! isset($schema['enum'])) {
            throw new InvalidArgumentException("{$path} has no type.");
        }

        $types = (array) ($schema['type'] ?? []);

        if (array_diff($types, self::TYPES) !== []) {
            throw new InvalidArgumentException("{$path} has an unknown type.");
        }

        if (in_array('object', $types, true)) {
            // Without this an answer could hold anything beside the known keys.
            if (($schema['additionalProperties'] ?? null) !== false || ! isset($schema['properties'])) {
                throw new InvalidArgumentException("{$path} needs properties and additionalProperties false.");
            }

            if (array_diff($schema['required'] ?? [], array_keys($schema['properties'])) !== []) {
                throw new InvalidArgumentException("{$path} requires a property it does not have.");
            }
        }

        if (in_array('array', $types, true) && ! isset($schema['items'])) {
            throw new InvalidArgumentException("{$path} needs items.");
        }

        foreach ($schema['properties'] ?? [] as $key => $property) {
            self::checkSchema($property, "{$path}.{$key}");
        }

        if (isset($schema['items'])) {
            self::checkSchema($schema['items'], "{$path}[]");
        }
    }

    /**
     * @param  array<string, mixed>  $schema
     */
    private static function problemIn(mixed $value, array $schema, string $path): ?string
    {
        if (isset($schema['type'])) {
            $fits = array_filter((array) $schema['type'], fn (string $type): bool => self::isOfType($value, $type));

            if ($fits === []) {
                return "{$path} has the wrong type";
            }
        }

        if (isset($schema['enum']) && ! in_array($value, $schema['enum'], true)) {
            return "{$path} is not one of the allowed values";
        }

        return match (true) {
            $value instanceof stdClass => self::problemInObject($value, $schema, $path),
            is_array($value) => self::problemInList($value, $schema, $path),
            is_string($value) => self::problemInText($value, $schema, $path),
            is_int($value), is_float($value) => self::outside($value, $schema, 'minimum', 'maximum')
                ? "{$path} is out of range"
                : null,
            default => null,
        };
    }

    private static function isOfType(mixed $value, string $type): bool
    {
        return match ($type) {
            'object' => $value instanceof stdClass,
            'array' => is_array($value),
            'string' => is_string($value),
            'number' => is_int($value) || (is_float($value) && is_finite($value)),
            // 80.0 is a whole number in JSON Schema.
            'integer' => is_int($value) || (is_float($value) && is_finite($value) && floor($value) === $value),
            'boolean' => is_bool($value),
            default => $value === null,
        };
    }

    /**
     * @param  array<string, mixed>  $schema
     */
    private static function problemInObject(stdClass $value, array $schema, string $path): ?string
    {
        $values = get_object_vars($value);
        $properties = $schema['properties'] ?? [];

        foreach ($schema['required'] ?? [] as $key) {
            if (! array_key_exists($key, $values)) {
                return "{$path}.{$key} is missing";
            }
        }

        foreach ($values as $key => $entry) {
            if (! isset($properties[$key])) {
                return "{$path} has an unknown key";
            }

            $problem = self::problemIn($entry, $properties[$key], "{$path}.{$key}");

            if ($problem !== null) {
                return $problem;
            }
        }

        return null;
    }

    /**
     * @param  array<mixed>  $value
     * @param  array<string, mixed>  $schema
     */
    private static function problemInList(array $value, array $schema, string $path): ?string
    {
        if (self::outside(count($value), $schema, 'minItems', 'maxItems')) {
            return "{$path} has the wrong number of entries";
        }

        foreach ($value as $index => $entry) {
            $problem = self::problemIn($entry, $schema['items'], "{$path}[{$index}]");

            if ($problem !== null) {
                return $problem;
            }
        }

        return null;
    }

    /**
     * @param  array<string, mixed>  $schema
     */
    private static function problemInText(string $value, array $schema, string $path): ?string
    {
        if (self::outside(mb_strlen($value), $schema, 'minLength', 'maxLength')) {
            return "{$path} has the wrong length";
        }

        if (isset($schema['pattern']) && preg_match('~'.str_replace('~', '\~', $schema['pattern']).'~uD', $value) !== 1) {
            return "{$path} does not match its pattern";
        }

        return null;
    }

    /**
     * @param  array<string, mixed>  $schema
     */
    private static function outside(int|float $value, array $schema, string $least, string $most): bool
    {
        return (isset($schema[$least]) && $value < $schema[$least])
            || (isset($schema[$most]) && $value > $schema[$most]);
    }
}
