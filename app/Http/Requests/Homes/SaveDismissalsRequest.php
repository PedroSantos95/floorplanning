<?php

namespace App\Http\Requests\Homes;

use App\Homes\DismissalsDocument;

class SaveDismissalsRequest extends SaveDocumentRequest
{
    public static function type(): string
    {
        return DismissalsDocument::class;
    }
}
