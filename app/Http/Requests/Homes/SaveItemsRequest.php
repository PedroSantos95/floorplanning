<?php

namespace App\Http\Requests\Homes;

use App\Homes\ItemsDocument;

class SaveItemsRequest extends SaveDocumentRequest
{
    public static function type(): string
    {
        return ItemsDocument::class;
    }
}
