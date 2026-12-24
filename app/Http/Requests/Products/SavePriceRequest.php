<?php

namespace App\Http\Requests\Products;

use App\Products\Money;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Only the price of a product. Without one the price is unknown.
 */
class SavePriceRequest extends FormRequest
{
    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, list<mixed>>
     */
    public function rules(): array
    {
        return [
            ...Money::rules(),
            'isReadAgain' => ['boolean'],
        ];
    }

    public function price(): ?int
    {
        return $this->filled('price') ? $this->integer('price') : null;
    }

    public function currency(): ?string
    {
        return $this->filled('currency') ? $this->string('currency')->toString() : null;
    }
}
