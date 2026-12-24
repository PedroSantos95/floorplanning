<?php

namespace App\Http\Controllers;

use App\Homes\SharedHome;
use App\Models\ShareLink;
use App\Models\User;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;
use SensitiveParameter;
use Symfony\Component\HttpFoundation\Response as HttpResponse;

/**
 * The only page that shows a home without signing in. It does not know who is
 * looking, see routes/shared.php.
 */
class SharedHomeController extends Controller
{
    /**
     * Show the variant of a share link as it is stored now. Every link that does
     * not work gets the same answer, so nobody learns whether it once did.
     */
    public function __invoke(Request $request, #[SensitiveParameter] string $token): Response|HttpResponse
    {
        $link = ShareLink::findWorking($token);

        if ($link === null) {
            return Inertia::render('shared/Unavailable')->toResponse($request)->setStatusCode(404);
        }

        return Inertia::render('shared/Show', [
            'home' => SharedHome::of($link->variant),
            // The defaults of the app and not the heights of the owner.
            'walkSettings' => (new User)->walkSettings(),
        ]);
    }
}
