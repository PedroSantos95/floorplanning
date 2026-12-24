<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * A 3D model the app ships with. It is the same for every user and changes
 * only through Database\Seeders\LibrarySeeder. The id is a readable text, such
 * as `sofa-two-seat`, and never changes, because items of homes refer to it.
 *
 * @property string $id
 * @property int $position
 * @property string $name
 * @property string $category
 * @property string $source_url
 * @property string $author
 * @property string $licence
 * @property Carbon $licence_checked_on
 * @property int $width_mm
 * @property int $min_width_mm
 * @property int $max_width_mm
 * @property int $depth_mm
 * @property int $min_depth_mm
 * @property int $max_depth_mm
 * @property int $height_mm
 * @property int $min_height_mm
 * @property int $max_height_mm
 * @property 'floor'|'ceiling' $mount
 * @property 'under'|'beside'|'above' $layer
 * @property 'rectangle'|'oval'|list<array{float|int, float|int}>|null $outline
 * @property bool $emits_light
 * @property array{kind: 'point'|'spot', at: list<int>, strength: float|int}|null $light
 * @property bool $tintable
 * @property bool $keeps_proportions
 */
class LibraryModel extends Model
{
    public $incrementing = false;

    public $timestamps = false;

    protected $keyType = 'string';

    /**
     * What the editor gets. The type is in `resources/js/editor/model/library.ts`.
     *
     * @return array<string, mixed>
     */
    public function forEditor(): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'category' => $this->category,
            'width' => $this->width_mm,
            'depth' => $this->depth_mm,
            'height' => $this->height_mm,
            'limits' => $this->sizeLimits(),
            'mount' => $this->mount,
            'layer' => $this->layer,
            'outline' => $this->outline ?? 'rectangle',
            'emitsLight' => $this->emits_light,
            'light' => $this->light,
            'tintable' => $this->tintable,
            'keepsProportions' => $this->keeps_proportions,
            'modelUrl' => $this->modelUrl(),
            'pictureUrl' => asset("library/{$this->id}.webp"),
        ];
    }

    public function modelUrl(): string
    {
        return asset("library/{$this->id}.glb");
    }

    /**
     * The smallest and the largest size of an item on each axis. The editor
     * holds sizes within these and the server checks them when items are saved.
     *
     * @return array{width: array{min: int, max: int}, depth: array{min: int, max: int}, height: array{min: int, max: int}}
     */
    public function sizeLimits(): array
    {
        return [
            'width' => ['min' => $this->min_width_mm, 'max' => $this->max_width_mm],
            'depth' => ['min' => $this->min_depth_mm, 'max' => $this->max_depth_mm],
            'height' => ['min' => $this->min_height_mm, 'max' => $this->max_height_mm],
        ];
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'licence_checked_on' => 'date',
            'outline' => 'json',
            'emits_light' => 'boolean',
            'light' => 'json',
            'tintable' => 'boolean',
            'keeps_proportions' => 'boolean',
        ];
    }
}
