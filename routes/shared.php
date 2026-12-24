<?php

use App\Http\Controllers\SharedHomeController;
use Illuminate\Support\Facades\Route;

/*
 * Pages that open without signing in. They have the middleware group `shared`
 * of bootstrap/app.php instead of `web`, so there is no session: the page is the
 * same for a visitor, the owner and any other user, and the secret address is
 * not stored as the last page of a session. Add only routes that read.
 */

// Anything after the slash gets the same answer as a wrong token.
Route::get('share/{token}', SharedHomeController::class)->where('token', '.*')->name('shared.show');
