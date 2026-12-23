<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * The picture of a floor plan that lies under the plan of a home. The file is
 * on the private disk. `width` and `height` are the pixels of that file, and
 * `mmPerPixel` in the placement counts those same pixels.
 *
 * `placement` changes only through App\Actions\Homes\SaveDocument, which keeps
 * `placement_version` in step.
 *
 * @property int $id
 * @property int $home_id
 * @property string $path
 * @property int $width
 * @property int $height
 * @property array{x: int, y: int, rotation: int|float, mmPerPixel: int|float|null, opacity: int, hidden: bool} $placement
 * @property int $placement_version
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
class PlanImage extends Model
{
    /** The private disk that holds the files. */
    public const string DISK = 'local';

    /** @var array<string, mixed> */
    protected $attributes = ['placement_version' => 1];

    /**
     * The folder with the image of a home. It is deleted with the home.
     */
    public static function folderOf(Home $home): string
    {
        return "plan-images/{$home->id}";
    }

    /**
     * @return BelongsTo<Home, $this>
     */
    public function home(): BelongsTo
    {
        return $this->belongsTo(Home::class);
    }

    /**
     * What the editor gets, `StoredPlanImage` in TypeScript.
     *
     * @return array<string, mixed>
     */
    public function forEditor(): array
    {
        return [
            'id' => $this->id,
            'url' => route('homes.image.show', [$this->home_id, $this->id], absolute: false),
            'width' => $this->width,
            'height' => $this->height,
            'placement' => $this->placement,
            'placementVersion' => $this->placement_version,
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
            'width' => 'integer',
            'height' => 'integer',
            'placement' => 'array',
            'placement_version' => 'integer',
        ];
    }
}
