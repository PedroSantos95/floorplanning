<?php

namespace App\Homes;

/**
 * A JSON document of a home that the editor saves as a whole.
 *
 * Everything the server accepts in the document is described by the class that
 * implements this. To add a field, add its rule to `rules()`, its key to the
 * `array:` rule of the object that holds it, and its limits to
 * `resources/js/editor/model/limits.json`. The TypeScript type sits beside it.
 */
interface HomeDocument
{
    /**
     * The key that holds the document in the request, and its database column.
     */
    public static function key(): string;

    /**
     * Rules for the document itself and for its lists, without their entries.
     *
     * @return array<string, list<string>>
     */
    public static function rules(): array;

    /**
     * Rules for the entries of each list, by the path of the list. They run
     * only when the list is within its limit, because Laravel first expands
     * them for every entry it received.
     *
     * @return array<string, array<string, list<string>>>
     */
    public static function entryRules(): array;

    /**
     * Problems that need more than one field to see, such as a wall that
     * refers to a missing corner. Runs only when every rule has passed.
     *
     * @param  array<mixed>  $document
     * @return array<string, string> messages by path
     */
    public static function problems(array $document): array;
}
