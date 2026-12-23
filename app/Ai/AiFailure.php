<?php

namespace App\Ai;

/**
 * Why a call failed, as stored in `ai_calls.failure`.
 */
enum AiFailure: string
{
    /** The tool is switched off or not installed. */
    case NotConnected = 'not_connected';

    /** No queue worker picked the call up in time. The AI was not asked. */
    case NotStarted = 'not_started';

    case TimeLimit = 'time_limit';

    /** The tool ended without an answer. */
    case Tool = 'tool';

    /** The answer does not have the fixed shape. */
    case WrongShape = 'wrong_shape';

    /** The worker stopped during the call. */
    case Interrupted = 'interrupted';

    public function message(): string
    {
        return __("ai.failed_{$this->value}");
    }
}
