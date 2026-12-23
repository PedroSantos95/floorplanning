<?php

namespace App\Policies;

use App\Models\Product;
use App\Models\User;
use Illuminate\Auth\Access\Response;

/**
 * A product belongs to the user who saved it. Everyone else gets 404, so that
 * an id never tells whether a product exists.
 */
class ProductPolicy
{
    public function view(User $user, Product $product): Response
    {
        return $this->owns($user, $product);
    }

    public function update(User $user, Product $product): Response
    {
        return $this->owns($user, $product);
    }

    public function delete(User $user, Product $product): Response
    {
        return $this->owns($user, $product);
    }

    private function owns(User $user, Product $product): Response
    {
        return $product->user_id === $user->id ? Response::allow() : Response::denyAsNotFound();
    }
}
