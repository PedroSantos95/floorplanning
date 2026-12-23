<?php

namespace App\Ai;

use App\Jobs\RunAiCall;
use App\Models\AiCall;
use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;

/**
 * The one place where the app starts an AI call. Call it only for a button that
 * says so. It keeps the rules: the same question is asked once, a user has one
 * call at a time, and nothing is tried again by itself.
 */
final readonly class AiConnection
{
    public function __construct(private AiProvider $provider) {}

    public function connected(): bool
    {
        return $this->provider->available();
    }

    public function providerName(): string
    {
        return $this->provider->name();
    }

    /**
     * Give the stored answer to this question, or start a call that runs in the
     * background. The result is finished or still waiting.
     *
     * @param  bool  $again  ask even when there is an answer, because the user
     *                       confirmed that it uses another call
     *
     * @throws AiRefused when nothing is connected or the user has a call running
     */
    public function request(User $user, AiRequest $request, bool $again = false): AiCall
    {
        $stored = $again ? null : AiCall::storedAnswer($user, $request);

        if ($stored !== null) {
            return $stored;
        }

        if (! $this->connected()) {
            throw AiRefused::notConnected();
        }

        AiCall::giveUpStale($user);

        try {
            $call = AiCall::start($user, $request);
        } catch (UniqueConstraintViolationException) {
            throw AiRefused::busy();
        }

        // The same question may have been answered between the two steps above.
        $stored = $again ? null : AiCall::storedAnswer($user, $request);

        if ($stored !== null) {
            $call->delete();

            return $stored;
        }

        RunAiCall::dispatch($call->id, $request);

        return $call->refresh();
    }
}
