<?php

namespace App\Http\Requests\Homes;

use App\Homes\OwnedDocument;
use App\Models\Home;

class SaveOwnedRequest extends SaveDocumentRequest
{
    public static function type(): string
    {
        return OwnedDocument::class;
    }

    /** The products are those of the owner of the home. */
    protected function problems(): array
    {
        $home = $this->route('home');

        return [
            ...parent::problems(),
            ...OwnedDocument::foreignProducts($this->document(), $home instanceof Home ? $home->user_id : 0),
        ];
    }
}
