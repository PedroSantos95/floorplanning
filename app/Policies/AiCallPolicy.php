<?php

namespace App\Policies;

use App\Models\AiCall;
use App\Models\User;
use Illuminate\Auth\Access\Response;

/**
 * A call belongs to the user who made it. Everyone else gets 404.
 */
class AiCallPolicy
{
    public function view(User $user, AiCall $aiCall): Response
    {
        return $aiCall->user_id === $user->id ? Response::allow() : Response::denyAsNotFound();
    }
}
