<?php

namespace App\Http\Requests\Homes;

use App\Homes\Limits;
use Illuminate\Foundation\Http\FormRequest;

/**
 * The body is the file itself, without a form around it. PHP then does not
 * apply `upload_max_filesize`, which is only 2 MB unless someone raised it.
 * What is in the file is checked by App\Homes\PlanPicture.
 */
class UploadPlanImageRequest extends FormRequest
{
    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return [
            // Where the centre of the image goes on the plan.
            'x' => ['required', 'integer', Limits::between('coordinate')],
            'y' => ['required', 'integer', Limits::between('coordinate')],
            'replaces' => ['nullable', 'integer'],
        ];
    }

    /**
     * These are in the address, because the body is the file.
     *
     * @return array<string, mixed>
     */
    public function validationData(): array
    {
        return $this->query();
    }

    public function x(): int
    {
        return (int) $this->validated('x');
    }

    public function y(): int
    {
        return (int) $this->validated('y');
    }

    /**
     * The id of the image that the user agreed to replace.
     */
    public function replaces(): ?int
    {
        $id = $this->validated('replaces');

        return $id === null ? null : (int) $id;
    }
}
