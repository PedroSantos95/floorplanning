<?php

namespace App\Http\Controllers;

use App\Models\Home;
use App\Models\ShareLink;
use App\Models\Variant;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Response;

/**
 * The share links of a home, for its owner. What a link opens is in
 * SharedHomeController.
 */
class ShareLinkController extends Controller
{
    /**
     * List the links of every variant of the home, the newest first.
     */
    public function index(Home $home): JsonResponse
    {
        return response()->json([
            'links' => $home->shareLinks()->with('variant')->latest('share_links.id')->get()
                ->map(fn (ShareLink $link): array => $link->forOwner()),
        ]);
    }

    /**
     * Create a link to a variant. This answer is the only one with its address.
     */
    public function store(Home $home, Variant $variant): JsonResponse
    {
        [$link, $token] = ShareLink::createFor($variant);

        return response()->json([
            'link' => $link->forOwner(),
            'url' => route('shared.show', $token),
        ], 201);
    }

    /**
     * Switch a link off. It stays in the list, and cannot be switched on again.
     */
    public function destroy(Home $home, ShareLink $shareLink): Response
    {
        $shareLink->revoke();

        return response()->noContent();
    }
}
