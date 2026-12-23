<?php

namespace App\Homes;

/**
 * How the plan image lies under the plan. The TypeScript side is
 * `resources/js/editor/model/planImage.ts`.
 */
final class PlacementDocument implements HomeDocument
{
    /**
     * A new image, with its centre at this point. The user has not said its
     * scale yet.
     *
     * @return array{x: int, y: int, rotation: int, mmPerPixel: null, opacity: int, hidden: bool}
     */
    public static function at(int $x, int $y): array
    {
        return [
            'x' => $x,
            'y' => $y,
            'rotation' => 0,
            'mmPerPixel' => null,
            'opacity' => 50,
            'hidden' => false,
        ];
    }

    public static function key(): string
    {
        return 'placement';
    }

    public static function rules(): array
    {
        return [
            'placement' => ['required', 'array:x,y,rotation,mmPerPixel,opacity,hidden'],
            'placement.x' => Limits::millimetres('coordinate'),
            'placement.y' => Limits::millimetres('coordinate'),
            // Degrees, not a length, so a fraction is fine.
            'placement.rotation' => ['required', 'numeric:strict', 'min:0', 'lt:360'],
            // Not a length but a ratio. Null until the user has set the scale.
            'placement.mmPerPixel' => ['present', 'nullable', 'numeric:strict', Limits::between('planImageScale')],
            'placement.opacity' => ['required', 'integer:strict', Limits::between('planImageOpacity')],
            'placement.hidden' => ['required', 'boolean:strict'],
        ];
    }

    public static function entryRules(): array
    {
        return [];
    }

    public static function problems(array $document): array
    {
        return [];
    }
}
