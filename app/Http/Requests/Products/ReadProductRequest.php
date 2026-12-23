<?php

namespace App\Http\Requests\Products;

use Illuminate\Foundation\Http\FormRequest;

class ReadProductRequest extends FormRequest
{
    /**
     * Get the validation rules that apply to the request. What an address may
     * be is checked by App\Products\Fetch\WebAddress.
     *
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return [
            'url' => ['required', 'string'],
            'again' => ['boolean'],
        ];
    }
}
