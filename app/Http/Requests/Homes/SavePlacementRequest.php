<?php

namespace App\Http\Requests\Homes;

use App\Homes\PlacementDocument;

class SavePlacementRequest extends SaveDocumentRequest
{
    public static function type(): string
    {
        return PlacementDocument::class;
    }
}
