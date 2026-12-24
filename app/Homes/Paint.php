<?php

namespace App\Homes;

use Illuminate\Support\Facades\File;

/**
 * The rules for how walls and floors look. The TypeScript side is
 * `resources/js/editor/model/paint.ts`.
 */
final class Paint
{
    /** A colour, always in small letters and with six digits. */
    public const string COLOUR = 'regex:/^#[0-9a-f]{6}$/D';

    /** The floor that has a colour and no texture. */
    public const string PLAIN = 'plain';

    /** @var list<string>|null */
    private static ?array $floors = null;

    /**
     * The ids a floor can have, from the file the editor reads too.
     *
     * @return list<string>
     */
    public static function floors(): array
    {
        return self::$floors ??= [
            self::PLAIN,
            ...array_column(File::json(resource_path('js/editor/model/floorMaterials.json'), JSON_THROW_ON_ERROR), 'id'),
        ];
    }
}
