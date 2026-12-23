<?php

namespace App\Ai;

/**
 * No AI. This is what the app starts with.
 */
final class OffProvider implements AiProvider
{
    public function name(): string
    {
        return __('ai.provider_off');
    }

    public function available(): bool
    {
        return false;
    }

    public function ask(AiRequest $request): mixed
    {
        throw new AiCallFailed(AiFailure::NotConnected);
    }
}
