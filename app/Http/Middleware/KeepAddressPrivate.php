<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * For pages whose address is a secret, such as a share link. Whoever has the
 * address can open the page.
 */
class KeepAddressPrivate
{
    /**
     * @param  Closure(Request): (Response)  $next
     */
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        $response->headers->set('X-Robots-Tag', 'noindex, nofollow, noarchive');
        $response->headers->set('Referrer-Policy', 'no-referrer');
        // A link that is switched off must not go on working from a cache.
        $response->headers->set('Cache-Control', 'no-store, private');

        return $response;
    }
}
