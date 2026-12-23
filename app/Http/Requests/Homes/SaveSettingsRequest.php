<?php

namespace App\Http\Requests\Homes;

use App\Homes\SettingsDocument;

class SaveSettingsRequest extends SaveDocumentRequest
{
    public static function type(): string
    {
        return SettingsDocument::class;
    }

    /**
     * What is stored, which leaves the defaults out.
     *
     * @return array<mixed>
     */
    public function document(): array
    {
        return SettingsDocument::changed(parent::document());
    }
}
