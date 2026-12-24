<?php

namespace App\Http\Controllers;

use App\Actions\Homes\CreateHome;
use App\Actions\Homes\SaveDocument;
use App\Http\Requests\Homes\HomeNameRequest;
use App\Http\Requests\Homes\SaveDismissalsRequest;
use App\Http\Requests\Homes\SaveItemsRequest;
use App\Http\Requests\Homes\SaveOwnedRequest;
use App\Http\Requests\Homes\SavePlanRequest;
use App\Http\Requests\Homes\SaveSettingsRequest;
use App\Models\Home;
use App\Models\LibraryModel;
use App\Models\Product;
use App\Models\Variant;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class HomeController extends Controller
{
    /**
     * Show the signed-in user's homes, the last changed first.
     */
    public function index(Request $request): Response
    {
        return Inertia::render('Dashboard', [
            'homes' => $request->user()->homes()
                ->latest('updated_at')
                ->latest('id')
                ->get(['id', 'name', 'updated_at'])
                ->map(fn (Home $home): array => [
                    'id' => $home->id,
                    'name' => $home->name,
                    'updatedAt' => $home->updated_at?->toIso8601String(),
                ]),
        ]);
    }

    /**
     * Create a home and open it.
     */
    public function store(HomeNameRequest $request, CreateHome $action): RedirectResponse
    {
        $home = $action->create($request->user(), $request->validated('name'));

        return to_route('homes.show', $home);
    }

    /**
     * Open a home in the editor.
     */
    public function show(Request $request, Home $home): Response
    {
        return Inertia::render('editor/Show', [
            'home' => [
                'id' => $home->id,
                'name' => $home->name,
                'plan' => $home->plan,
                'planVersion' => $home->plan_version,
                'settings' => $home->settingsWithDefaults(),
                'settingsVersion' => $home->settings_version,
                'planImage' => $home->planImage?->forEditor(),
            ],
            'variants' => $home->variants->sortBy('id')->values()
                ->map(fn (Variant $variant): array => $variant->forEditor()),
            'openVariantId' => $home->openVariant()->id,
            'library' => LibraryModel::query()->orderBy('position')->get()
                ->map(fn (LibraryModel $model): array => $model->forEditor()),
            // The owner is the signed-in user, see HomePolicy.
            'products' => $request->user()->products()->with('partsList')->latest('id')->get()
                ->map(fn (Product $product): array => $product->forEditor()),
            'walkSettings' => $request->user()->walkSettings(),
        ]);
    }

    /**
     * Rename a home.
     */
    public function update(HomeNameRequest $request, Home $home): RedirectResponse
    {
        $home->update($request->validated());

        Inertia::flash('toast', ['type' => 'success', 'message' => __('homes.renamed')]);

        return to_route('dashboard');
    }

    /**
     * Delete a home with everything in it.
     */
    public function destroy(Home $home): RedirectResponse
    {
        $home->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => __('homes.deleted')]);

        return to_route('dashboard');
    }

    /**
     * Save the plan and answer with the version that is now stored.
     */
    public function savePlan(SavePlanRequest $request, Home $home, SaveDocument $action): JsonResponse
    {
        return response()->json([
            'version' => $action->save($home, $request::type(), $request->document(), $request->version()),
        ]);
    }

    /**
     * Save the settings and answer with the version that is now stored.
     */
    public function saveSettings(SaveSettingsRequest $request, Home $home, SaveDocument $action): JsonResponse
    {
        return response()->json([
            'version' => $action->save($home, $request::type(), $request->document(), $request->version()),
        ]);
    }

    /**
     * Save the items of a variant and answer with the version that is now stored.
     */
    public function saveItems(SaveItemsRequest $request, Home $home, Variant $variant, SaveDocument $action): JsonResponse
    {
        return response()->json([
            'version' => $action->save($variant, $request::type(), $request->document(), $request->version()),
        ]);
    }

    /**
     * Save which warnings about a variant the user has dismissed and answer
     * with the version that is now stored.
     */
    public function saveDismissals(SaveDismissalsRequest $request, Home $home, Variant $variant, SaveDocument $action): JsonResponse
    {
        return response()->json([
            'version' => $action->save($variant, $request::type(), $request->document(), $request->version()),
        ]);
    }

    /**
     * Save which products the user already owns, for the shopping list of a
     * variant, and answer with the version that is now stored.
     */
    public function saveOwned(SaveOwnedRequest $request, Home $home, Variant $variant, SaveDocument $action): JsonResponse
    {
        return response()->json([
            'version' => $action->save($variant, $request::type(), $request->document(), $request->version()),
        ]);
    }
}
