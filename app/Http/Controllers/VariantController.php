<?php

namespace App\Http\Controllers;

use App\Actions\Homes\ManageVariants;
use App\Http\Requests\Homes\HomeNameRequest;
use App\Models\Home;
use App\Models\Variant;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Response;

/**
 * The furniture arrangements of a home. The editor calls these while it stays
 * open, so they answer with JSON.
 */
class VariantController extends Controller
{
    /**
     * Add a variant without items.
     */
    public function store(Home $home, ManageVariants $action): JsonResponse
    {
        return response()->json(['variant' => $action->addEmpty($home)->forEditor()], 201);
    }

    /**
     * Add a copy of a variant as it is stored.
     */
    public function duplicate(Home $home, Variant $variant, ManageVariants $action): JsonResponse
    {
        return response()->json(['variant' => $action->duplicate($home, $variant)->forEditor()], 201);
    }

    /**
     * Rename a variant.
     */
    public function update(HomeNameRequest $request, Home $home, Variant $variant): JsonResponse
    {
        $variant->update($request->validated());
        $home->touch();

        return response()->json(['name' => $variant->name]);
    }

    /**
     * Delete a variant, unless it is the last one.
     */
    public function destroy(Home $home, Variant $variant, ManageVariants $action): Response
    {
        $action->delete($home, $variant);

        return response()->noContent();
    }

    /**
     * Remember which variant the editor shows, so that it opens there again.
     */
    public function open(Home $home, Variant $variant): Response
    {
        $home->rememberOpenVariant($variant);

        return response()->noContent();
    }
}
