<?php

namespace App\Http\Requests\Homes;

use App\Homes\HomeDocument;
use App\Homes\Limits;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\ValidationException;
use Illuminate\Validation\Validator;

/**
 * Checks a save of one document: `{"version": 3, "<key>": …}`.
 */
abstract class SaveDocumentRequest extends FormRequest
{
    /**
     * @return class-string<HomeDocument>
     */
    abstract public static function type(): string;

    /**
     * Refuse a save that is too large before looking inside it.
     */
    protected function prepareForValidation(): void
    {
        if (strlen($this->getContent()) > Limits::count('documentBytes')) {
            throw ValidationException::withMessages([static::type()::key() => __('homes.invalid_size')]);
        }
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        $rules = ['version' => ['required', 'integer:strict', 'min:1'], ...static::type()::rules()];

        foreach (static::type()::entryRules() as $path => $fields) {
            $list = $this->input($path);

            // A list over its limit is refused by its own rule.
            if (! is_array($list) || count($list) > Limits::count(last(explode('.', $path)))) {
                continue;
            }

            foreach ($fields as $field => $fieldRules) {
                $rules[rtrim("{$path}.*.{$field}", '.')] = $fieldRules;
            }
        }

        return $rules;
    }

    /**
     * Get the checks that run after the rules.
     *
     * @return list<callable(Validator): void>
     */
    public function after(): array
    {
        return [function (Validator $validator): void {
            if ($validator->errors()->isNotEmpty()) {
                return;
            }

            foreach ($this->problems() as $path => $message) {
                $validator->errors()->add($path, $message);
            }
        }];
    }

    /**
     * @return array<string, string> messages by path
     */
    protected function problems(): array
    {
        return static::type()::problems($this->document());
    }

    /**
     * @return array<mixed>
     */
    public function document(): array
    {
        return $this->array(static::type()::key());
    }

    public function version(): int
    {
        return $this->integer('version');
    }
}
