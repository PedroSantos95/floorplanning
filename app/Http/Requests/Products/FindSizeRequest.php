<?php

namespace App\Http\Requests\Products;

use Illuminate\Foundation\Http\FormRequest;

class FindSizeRequest extends FormRequest
{
    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return ['url' => ['required', 'string']];
    }
}
