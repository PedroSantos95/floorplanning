<?php

namespace App\Homes;

use App\Models\LibraryModel;
use App\Models\Variant;

/**
 * What someone with a share link gets of a variant. They have no account, so
 * every field they get is named here and nothing else is passed on. Do not use
 * `forEditor()` here: what the editor gets later would become public with it.
 *
 * A new field of the plan or of an item is not shared until it is added here.
 * `tests/Feature/Homes/SharedHomeTest.php` fails until that is decided. Never
 * add what belongs to the user alone, such as the name of the home, the plan
 * image, dismissed warnings, or the name, price, address, photo or id of a
 * product. Measured distances are notes of the owner and stay out too.
 */
final class SharedHome
{
    private const array PLAN_LISTS = [
        'vertices' => ['id', 'x', 'y'],
        'walls' => ['id', 'start', 'end', 'thickness', 'height', 'leftColour', 'rightColour'],
        'openings' => ['id', 'wallId', 'type', 'offset', 'width', 'height', 'sill', 'hinge', 'swing'],
        // The plan shows the names, and the owner is told so.
        'rooms' => ['id', 'x', 'y', 'name', 'wallColour', 'floorMaterial', 'floorColour', 'floorRotation'],
    ];

    /** The others are for drawing and checking, which a visitor cannot do. */
    private const array SETTINGS = ['outsideColour', 'ceilingColour'];

    /** The light depends on the place of the sun. The page does not name it. */
    private const array SUN = ['northDeg', 'latitude', 'longitude', 'date', 'timeMinutes'];

    private const array ITEM = [
        'id', 'libraryModelId', 'x', 'y', 'rotation', 'width', 'depth', 'height', 'elevation', 'mount',
        // How the item looks. It does not say which product it comes from.
        'colour',
    ];

    /**
     * The type is `SharedHome` in `resources/js/editor/model/sharedHome.ts`.
     *
     * @return array{plan: array<string, mixed>, settings: array<string, mixed>, items: list<array<string, mixed>>, library: list<array<string, mixed>>}
     */
    public static function of(Variant $variant): array
    {
        return [
            'plan' => self::plan($variant->home->plan),
            'settings' => self::only($variant->home->settingsWithDefaults(), self::SETTINGS),
            'items' => self::entries($variant->items, self::ITEM),
            'library' => self::library($variant),
        ];
    }

    /**
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    private static function plan(array $plan): array
    {
        $shared = ['schema' => $plan['schema']];

        foreach (self::PLAN_LISTS as $list => $fields) {
            // Older plans have no names of rooms.
            if (isset($plan[$list])) {
                $shared[$list] = self::entries($plan[$list], $fields);
            }
        }

        // Without values the browser takes its defaults.
        if (isset($plan['sun'])) {
            $shared['sun'] = self::only($plan['sun'], self::SUN);
        }

        return $shared;
    }

    /**
     * The models that the items are drawn with. They come with the app and are
     * the same for everyone.
     *
     * @return list<array<string, mixed>>
     */
    private static function library(Variant $variant): array
    {
        return array_values(LibraryModel::query()
            ->whereIn('id', array_unique(array_column($variant->items, 'libraryModelId')))
            ->orderBy('position')
            ->get()
            ->map(fn (LibraryModel $model): array => [
                'id' => $model->id,
                'name' => $model->name,
                'width' => $model->width_mm,
                'depth' => $model->depth_mm,
                'height' => $model->height_mm,
                'outline' => $model->outline ?? 'rectangle',
                'modelUrl' => $model->modelUrl(),
                'tintable' => $model->tintable,
            ])
            ->all());
    }

    /**
     * @param  list<array<string, mixed>>  $entries
     * @param  list<string>  $fields
     * @return list<array<string, mixed>>
     */
    private static function entries(array $entries, array $fields): array
    {
        return array_map(fn (array $entry): array => self::only($entry, $fields), $entries);
    }

    /**
     * @param  array<string, mixed>  $entry
     * @param  list<string>  $fields
     * @return array<string, mixed>
     */
    private static function only(array $entry, array $fields): array
    {
        return array_intersect_key($entry, array_flip($fields));
    }
}
