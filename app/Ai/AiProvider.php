<?php

namespace App\Ai;

/**
 * An AI that can answer a request. Only App\Jobs\RunAiCall asks one. Features
 * use App\Ai\AiConnection, which keeps the rules for using it sparingly.
 */
interface AiProvider
{
    /**
     * The name the user sees.
     */
    public function name(): string;

    /**
     * Whether a call can be started. Must be quick and must not call the AI.
     */
    public function available(): bool;

    /**
     * Ask once, without retries. The answer is decoded JSON with its objects as
     * stdClass, and it has not been checked against the shape.
     *
     * @throws AiCallFailed
     */
    public function ask(AiRequest $request): mixed;
}
