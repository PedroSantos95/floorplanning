<?php

namespace App\Actions\Homes;

use App\Homes\PlacementDocument;
use App\Homes\PlanImageExists;
use App\Homes\PlanPicture;
use App\Models\Home;
use App\Models\PlanImage;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

/**
 * Puts a picture under the plan of a home, in the place of the one it has.
 */
class StorePlanImage
{
    /**
     * @param  Home  $home  already authorized for the signed-in user
     * @param  int|null  $replaces  the id of the image the user agreed to replace
     *
     * @throws PlanImageExists when the home has another image than that one
     */
    public function store(Home $home, PlanPicture $picture, int $x, int $y, ?int $replaces): PlanImage
    {
        $disk = Storage::disk(PlanImage::DISK);
        $path = PlanImage::folderOf($home).'/'.Str::random(40).'.'.$picture->extension;

        if (! $disk->put($path, $picture->bytes)) {
            throw new RuntimeException('The plan image could not be written.');
        }

        try {
            [$image, $old] = DB::transaction(function () use ($home, $picture, $path, $x, $y, $replaces): array {
                $old = $home->planImage()->first();

                if ($old?->id !== $replaces) {
                    throw new PlanImageExists;
                }

                $old?->delete();

                $image = new PlanImage;
                $image->forceFill([
                    'home_id' => $home->id,
                    'path' => $path,
                    'width' => $picture->width,
                    'height' => $picture->height,
                    'placement' => PlacementDocument::at($x, $y),
                ])->save();
                $home->touch();

                return [$image, $old];
            });
        } catch (Throwable $problem) {
            $disk->delete($path);

            // Two uploads arrived together, and the other one was first.
            throw $problem instanceof UniqueConstraintViolationException ? new PlanImageExists : $problem;
        }

        if ($old !== null) {
            $disk->delete($old->path);
        }

        return $image;
    }
}
