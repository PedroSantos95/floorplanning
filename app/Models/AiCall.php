<?php

namespace App\Models;

use App\Ai\AiFailure;
use App\Ai\AiRequest;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * One call to the AI. It is waiting, then running, then done or failed.
 *
 * `active_user_id` is the user while the call is waiting or running and empty
 * afterwards. It is unique, so the database itself allows one call at a time.
 *
 * @property int $id
 * @property int $user_id
 * @property int|null $active_user_id
 * @property string $purpose
 * @property string $fingerprint
 * @property string $status
 * @property AiFailure|null $failure
 * @property array<string, mixed>|null $answer
 * @property int|null $duration_ms
 * @property Carbon|null $started_at
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 */
class AiCall extends Model
{
    public const string WAITING = 'waiting';

    public const string RUNNING = 'running';

    public const string DONE = 'done';

    public const string FAILED = 'failed';

    /**
     * @return BelongsTo<User, $this>
     */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /**
     * The last answer this user got to the same question.
     */
    public static function storedAnswer(User $user, AiRequest $request): ?self
    {
        return self::query()
            ->whereBelongsTo($user)
            ->where('purpose', $request->purpose)
            ->where('fingerprint', $request->fingerprint())
            ->where('status', self::DONE)
            ->latest('id')
            ->first();
    }

    /**
     * The last call for the same question that the AI answered in a way that
     * cannot be used. For a feature that may not ask twice by itself.
     */
    public static function unusableAnswer(User $user, AiRequest $request): ?self
    {
        return self::query()
            ->whereBelongsTo($user)
            ->where('purpose', $request->purpose)
            ->where('fingerprint', $request->fingerprint())
            ->where('failure', AiFailure::WrongShape)
            ->latest('id')
            ->first();
    }

    /**
     * Fails with a unique constraint when the user has a call that is not over.
     */
    public static function start(User $user, AiRequest $request): self
    {
        $call = new self;
        $call->forceFill([
            'user_id' => $user->id,
            'active_user_id' => $user->id,
            'purpose' => $request->purpose,
            'fingerprint' => $request->fingerprint(),
            'status' => self::WAITING,
        ])->save();

        return $call;
    }

    /**
     * @return bool whether the call was still waiting
     */
    public static function markRunning(int $id): bool
    {
        return self::query()->whereKey($id)->where('status', self::WAITING)
            ->update(['status' => self::RUNNING, 'started_at' => now()]) === 1;
    }

    /**
     * Store the checked answer as JSON, or why there is none.
     */
    public static function finish(int $id, string|AiFailure $result, int $milliseconds): void
    {
        $failed = $result instanceof AiFailure;

        self::query()->whereKey($id)->where('status', self::RUNNING)->update([
            'status' => $failed ? self::FAILED : self::DONE,
            'failure' => $failed ? $result->value : null,
            'answer' => $failed ? null : $result,
            'duration_ms' => $milliseconds,
            'active_user_id' => null,
        ]);
    }

    /**
     * End the calls of a user that nobody works on any more, because no queue
     * worker is there or it stopped halfway.
     */
    public static function giveUpStale(User $user): void
    {
        $giveUp = fn (string $status, string $since, int $seconds, AiFailure $failure): int => self::query()
            ->where('active_user_id', $user->id)
            ->where('status', $status)
            ->where($since, '<', now()->subSeconds($seconds))
            ->update(['status' => self::FAILED, 'failure' => $failure, 'active_user_id' => null]);

        $giveUp(self::WAITING, 'created_at', config()->integer('ai.start_limit'), AiFailure::NotStarted);
        $giveUp(self::RUNNING, 'started_at', self::secondsUntilInterrupted(), AiFailure::Interrupted);
    }

    /**
     * After this a running call is not coming back. The tool is stopped earlier.
     */
    public static function secondsUntilInterrupted(): int
    {
        return config()->integer('ai.time_limit') + 30;
    }

    /**
     * Calls that reached the AI, with those that failed.
     *
     * @return array{today: int, total: int}
     */
    public static function countsFor(User $user): array
    {
        $calls = fn (): Builder => self::query()
            ->whereBelongsTo($user)
            ->whereNotNull('started_at')
            // The tool was gone when the call began, so nothing was asked.
            ->where(fn (Builder $query) => $query
                ->whereNull('failure')
                ->orWhere('failure', '!=', AiFailure::NotConnected));

        return [
            'today' => $calls()->where('started_at', '>=', today())->count(),
            'total' => $calls()->count(),
        ];
    }

    /**
     * What the browser needs, see `resources/js/lib/aiCall.ts`.
     *
     * @return array{id: int, status: string, answer: array<string, mixed>|null, failure: string|null, message: string|null}
     */
    public function forBrowser(): array
    {
        return [
            'id' => $this->id,
            'status' => $this->status,
            'answer' => $this->answer,
            'failure' => $this->failure?->value,
            'message' => $this->failure?->message(),
        ];
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'failure' => AiFailure::class,
            'answer' => 'array',
            'duration_ms' => 'integer',
            'started_at' => 'datetime',
        ];
    }
}
