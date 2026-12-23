<?php

namespace App\Http\Requests\Homes;

use App\Homes\ItemsDocument;
use App\Models\Home;

class SaveItemsRequest extends SaveDocumentRequest
{
    public static function type(): string
    {
        return ItemsDocument::class;
    }

    /** The products are those of the owner of the home. */
    protected function problems(): array
    {
        $home = $this->route('home');

        return [
            ...parent::problems(),
            ...ItemsDocument::foreignProducts($this->document(), $home instanceof Home ? $home->user_id : 0),
        ];
    }
}
