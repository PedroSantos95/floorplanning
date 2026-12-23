<?php

namespace App\Ai;

use Illuminate\Support\Facades\File;
use Illuminate\Support\Sleep;

/**
 * Recorded answers instead of an AI, for tests and for trying a feature in the
 * browser without spending a call.
 */
final class FakeProvider implements AiProvider
{
    /** @var list<AiRequest> what was asked, in order */
    public array $asked = [];

    /** @var array<string, mixed> */
    private array $answers = [];

    /**
     * @param  string  $folder  holds `<purpose>.json` files
     * @param  int  $seconds  how long an answer takes
     */
    public function __construct(private readonly string $folder, private readonly int $seconds = 0) {}

    /**
     * Answer every request for a purpose with this from now on, or fail.
     *
     * @param  array<string, mixed>|AiFailure  $answer
     */
    public function answer(string $purpose, array|AiFailure $answer): void
    {
        $this->answers[$purpose] = $answer;
    }

    public function name(): string
    {
        return __('ai.provider_fake');
    }

    public function available(): bool
    {
        return true;
    }

    public function ask(AiRequest $request): mixed
    {
        $this->asked[] = $request;

        if ($this->seconds > 0) {
            Sleep::for($this->seconds)->seconds();
        }

        $answer = $this->answers[$request->purpose] ?? null;

        if ($answer instanceof AiFailure) {
            throw new AiCallFailed($answer);
        }

        if ($answer !== null) {
            return json_decode(json_encode($answer, JSON_THROW_ON_ERROR), false, 512, JSON_THROW_ON_ERROR);
        }

        $file = "{$this->folder}/{$request->purpose}.json";

        if (! File::exists($file)) {
            throw new AiCallFailed(AiFailure::Tool, "There is no recorded answer for [{$request->purpose}].");
        }

        return json_decode(File::get($file), false, 512, JSON_THROW_ON_ERROR);
    }
}
