<?php

namespace App\Policies;

use App\Models\Home;
use App\Models\User;
use Illuminate\Auth\Access\Response;

/**
 * A home belongs to the user who created it. Everyone else gets 404, so that
 * an id never tells whether a home exists. A variant follows its home.
 */
class HomePolicy
{
    public function view(User $user, Home $home): Response
    {
        return $this->owns($user, $home);
    }

    public function update(User $user, Home $home): Response
    {
        return $this->owns($user, $home);
    }

    public function delete(User $user, Home $home): Response
    {
        return $this->owns($user, $home);
    }

    private function owns(User $user, Home $home): Response
    {
        return $home->user_id === $user->id ? Response::allow() : Response::denyAsNotFound();
    }
}
