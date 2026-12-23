<?php

namespace App\Jobs;

use App\Ai\AiCallFailed;
use App\Ai\AiFailure;
use App\Ai\AiProvider;
use App\Ai\AiRequest;
use App\Models\AiCall;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Asks the AI once and stores what came of it. Only App\Ai\AiConnection
 * dispatches this.
 */
class RunAiCall implements ShouldQueue
{
    use Queueable;

    public int $tries = 1;

    /** Longer than the call itself may take. */
    public int $timeout;

    public function __construct(public readonly int $callId, public readonly AiRequest $request)
    {
        $this->timeout = AiCall::secondsUntilInterrupted();
    }

    public function handle(AiProvider $provider): void
    {
        // Also false when the user was already told that it did not start.
        if (! AiCall::markRunning($this->callId)) {
            return;
        }

        $started = hrtime(true);
        $answer = null;
        $failure = null;

        try {
            $answer = $provider->ask($this->request);
            $problem = $this->request->shape->problem($answer);

            if ($problem !== null) {
                throw new AiCallFailed(AiFailure::WrongShape, $problem);
            }
        } catch (AiCallFailed $error) {
            $failure = $error->reason;
            Log::warning('An AI call failed.', [
                'call' => $this->callId,
                'purpose' => $this->request->purpose,
                'reason' => $failure->value,
                'message' => $error->getMessage(),
            ]);
        } catch (Throwable $error) {
            $failure = AiFailure::Tool;
            report($error);
        }

        AiCall::finish(
            $this->callId,
            $failure ?? json_encode($answer, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION),
            intdiv(hrtime(true) - $started, 1_000_000),
        );
    }
}
