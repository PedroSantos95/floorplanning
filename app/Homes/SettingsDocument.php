<?php

namespace App\Homes;

use App\Models\Home;

/**
 * The settings of a home. The TypeScript side is `HomeSettings` in
 * `resources/js/editor/model/plan.ts`. The editor sends all of them, and
 * `changed()` gives those that are stored.
 */
final class SettingsDocument implements HomeDocument
{
    public static function key(): string
    {
        return 'settings';
    }

    public static function rules(): array
    {
        return [
            'settings' => ['required', 'array:'.implode(',', array_keys(Home::DEFAULT_SETTINGS))],
            'settings.wallThickness' => Limits::millimetres('wallThickness'),
            'settings.wallHeight' => Limits::millimetres('wallHeight'),
            'settings.walkwayWidth' => Limits::millimetres('walkwayWidth'),
            'settings.outsideColour' => ['required', 'string', Paint::COLOUR],
            'settings.ceilingColour' => ['required', 'string', Paint::COLOUR],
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

    /**
     * Only the settings that differ from the defaults.
     *
     * @param  array<mixed>  $settings
     * @return array<mixed>
     */
    public static function changed(array $settings): array
    {
        return array_diff_assoc($settings, Home::DEFAULT_SETTINGS);
    }
}
