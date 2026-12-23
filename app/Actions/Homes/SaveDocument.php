<?php

namespace App\Actions\Homes;

use App\Homes\HomeDocument;
use App\Homes\VersionConflict;
use App\Models\Home;
use App\Models\PlanImage;
use App\Models\Variant;

/**
 * Stores a JSON document in the column named by its key, next to the column
 * `<key>_version`.
 *
 * The UPDATE statement itself compares the version. When two saves that started
 * from the same version arrive together, the database lets one of them change
 * the row, and the other one finds nothing left to update.
 */
class SaveDocument
{
    /**
     * @param  Home|Variant|PlanImage  $model  already authorized for the signed-in user
     * @param  class-string<HomeDocument>  $type
     * @param  array<mixed>  $document
     * @return int the version that is now stored
     *
     * @throws VersionConflict when the stored version is a different one
     */
    public function save(Home|Variant|PlanImage $model, string $type, array $document, int $version): int
    {
        $column = $type::key();
        $versionColumn = "{$column}_version";

        // Storing what is already there changes nothing, whatever version the
        // save started from. A repeated save gets the same answer again.
        if ($this->isSame($model->getAttribute($column), $document)) {
            return $model->getAttribute($versionColumn);
        }

        $updated = $model->newQuery()
            ->whereKey($model->getKey())
            ->where($versionColumn, $version)
            ->update([
                $column => json_encode($document, JSON_THROW_ON_ERROR),
                $versionColumn => $version + 1,
            ]);

        if ($updated === 1) {
            if (! $model instanceof Home) {
                $model->home()->touch();
            }

            return $version + 1;
        }

        // Another save came first, or the home is gone, which answers 404.
        $stored = $model->fresh() ?? abort(404);

        // The other save may have been this same one, sent twice.
        return $this->isSame($stored->getAttribute($column), $document)
            ? $stored->getAttribute($versionColumn)
            : throw new VersionConflict($stored->getAttribute($versionColumn));
    }

    /**
     * Compare what would be stored. The order of keys carries no meaning, the
     * order of lists does.
     *
     * @param  array<mixed>  $stored
     * @param  array<mixed>  $document
     */
    private function isSame(array $stored, array $document): bool
    {
        return json_encode($this->sortKeys($stored), JSON_THROW_ON_ERROR)
            === json_encode($this->sortKeys($document), JSON_THROW_ON_ERROR);
    }

    /**
     * @param  array<mixed>  $value
     * @return array<mixed>
     */
    private function sortKeys(array $value): array
    {
        if (! array_is_list($value)) {
            ksort($value);
        }

        return array_map(fn (mixed $entry): mixed => is_array($entry) ? $this->sortKeys($entry) : $entry, $value);
    }
}
