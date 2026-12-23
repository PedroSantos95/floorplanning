<?php

namespace App\Http\Requests\Products;

use App\Homes\Limits;
use App\Products\Fetch\FetchFailed;
use App\Products\Fetch\WebAddress;
use App\Products\Money;
use App\Products\ProductPhoto;
use App\Products\ProductValues;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Http\UploadedFile;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

/**
 * @phpstan-import-type Values from \App\Actions\Products\SaveProduct
 */
class SaveProductRequest extends FormRequest
{
    private const int PHOTO_KILOBYTES = 10240;

    private ?string $photo = null;

    private ?string $url = null;

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, list<mixed>>
     */
    public function rules(): array
    {
        $size = ['required', 'integer', Limits::between('itemSize')];
        $text = ['nullable', 'string', 'max:'.Limits::count('productText')];

        return [
            'url' => ['nullable', 'string'],
            'isReadAgain' => ['boolean'],
            'name' => ['required', 'string', 'max:'.Limits::count('productName')],
            'price' => ['nullable', 'required_with:currency', 'integer', 'between:1,'.Money::MAX],
            'currency' => ['nullable', 'required_with:price', 'string', Rule::in(array_keys(Money::currencies()))],
            'width' => $size,
            'depth' => $size,
            'height' => $size,
            'colour' => $text,
            'category' => $text,
            'photo' => ['nullable', 'file', 'max:'.self::PHOTO_KILOBYTES],
            'withoutPhoto' => ['boolean'],
        ];
    }

    /**
     * @return list<callable(Validator): void>
     */
    public function after(): array
    {
        return [
            function (Validator $validator): void {
                if ($validator->errors()->isNotEmpty()) {
                    return;
                }

                $file = $this->file('photo');

                if ($file instanceof UploadedFile) {
                    $this->photo = ProductPhoto::copy($file->getContent());

                    if ($this->photo === null) {
                        $validator->errors()->add('photo', __('product.photo_invalid'));
                    }
                }

                if ($this->filled('url')) {
                    try {
                        $this->url = WebAddress::parse($this->string('url')->toString())->url();
                    } catch (FetchFailed) {
                        $validator->errors()->add('url', __('product.failed_invalid_address'));
                    }
                }
            },
        ];
    }

    /** The address in the one spelling that is stored. */
    public function address(): ?string
    {
        return $this->url;
    }

    /** The small copy of an uploaded photo. */
    public function photo(): ?string
    {
        return $this->photo;
    }

    /**
     * @return Values
     */
    public function values(): array
    {
        return [
            'name' => (string) ProductValues::text($this->validated('name'), 'productName'),
            'price' => $this->filled('price') ? $this->integer('price') : null,
            'currency' => $this->filled('currency') ? $this->string('currency')->toString() : null,
            'width' => $this->integer('width'),
            'depth' => $this->integer('depth'),
            'height' => $this->integer('height'),
            'colour' => $this->validated('colour'),
            'category' => $this->validated('category'),
        ];
    }
}
