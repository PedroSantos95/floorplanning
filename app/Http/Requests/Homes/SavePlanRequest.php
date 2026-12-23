<?php

namespace App\Http\Requests\Homes;

use App\Homes\PlanDocument;

class SavePlanRequest extends SaveDocumentRequest
{
    public static function type(): string
    {
        return PlanDocument::class;
    }
}
