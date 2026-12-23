<?php

namespace App\Http\Requests\Homes;

use Illuminate\Foundation\Http\FormRequest;

class HomeNameRequest extends FormRequest
{
    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return ['name' => ['required', 'string', 'max:100']];
    }
}
