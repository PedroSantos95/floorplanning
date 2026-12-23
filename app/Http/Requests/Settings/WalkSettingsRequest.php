<?php

namespace App\Http\Requests\Settings;

use App\Homes\Limits;
use Illuminate\Foundation\Http\FormRequest;

/**
 * Checks the height and the eye heights of a user, in whole millimetres. The
 * editor reads the same limits.
 */
class WalkSettingsRequest extends FormRequest
{
    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        $eyeHeight = Limits::millimetres('eyeHeight');

        return [
            'height' => Limits::millimetres('bodyHeight'),
            'eyeHeights' => ['required', 'array:standing,seated,child,wheelchair'],
            // Empty means that it follows from the height.
            'eyeHeights.standing' => ['present', 'nullable', ...array_slice($eyeHeight, 1)],
            'eyeHeights.seated' => $eyeHeight,
            'eyeHeights.child' => $eyeHeight,
            'eyeHeights.wheelchair' => $eyeHeight,
        ];
    }

    public function height(): int
    {
        return $this->integer('height');
    }

    /**
     * @return array{standing: int|null, seated: int, child: int, wheelchair: int}
     */
    public function eyeHeights(): array
    {
        return [
            'standing' => $this->filled('eyeHeights.standing') ? $this->integer('eyeHeights.standing') : null,
            'seated' => $this->integer('eyeHeights.seated'),
            'child' => $this->integer('eyeHeights.child'),
            'wheelchair' => $this->integer('eyeHeights.wheelchair'),
        ];
    }
}
