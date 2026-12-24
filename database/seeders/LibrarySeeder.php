<?php

namespace Database\Seeders;

use App\Models\LibraryModel;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\File;

/**
 * Brings the library in line with `resources/library/catalogue.json`. Run it
 * after every update. It adds and changes models by their id and removes none,
 * because a home may still use them.
 */
class LibrarySeeder extends Seeder
{
    /**
     * Run the database seeds.
     */
    public function run(): void
    {
        $catalogue = File::json(resource_path('library/catalogue.json'), JSON_THROW_ON_ERROR);
        $rows = [];

        foreach ($catalogue['models'] as $position => $model) {
            $source = $catalogue['sources'][$model['source']];
            $row = [
                'id' => $model['id'],
                'position' => $position,
                'name' => $model['name'],
                'category' => $model['category'],
                'source_url' => $source['url'],
                'author' => $source['author'],
                'licence' => $source['licence'],
                'licence_checked_on' => $source['checkedOn'],
                'mount' => $model['mount'],
                'layer' => $model['layer'],
                'outline' => json_encode($model['outline'], JSON_THROW_ON_ERROR),
                'emits_light' => $model['emitsLight'],
                'light' => isset($model['light']) ? json_encode($model['light'], JSON_THROW_ON_ERROR) : null,
                'tintable' => $model['tintable'],
                'keeps_proportions' => $model['keepsProportions'],
            ];

            foreach (['width', 'depth', 'height'] as $axis) {
                $row["{$axis}_mm"] = $model[$axis];
                $row["min_{$axis}_mm"] = $model['limits'][$axis]['min'];
                $row["max_{$axis}_mm"] = $model['limits'][$axis]['max'];
            }

            $rows[] = $row;
        }

        LibraryModel::query()->upsert($rows, ['id']);
    }
}
