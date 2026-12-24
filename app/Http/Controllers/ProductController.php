<?php

namespace App\Http\Controllers;

use App\Actions\Products\ReadProductPage;
use App\Actions\Products\SaveProduct;
use App\Ai\AiConnection;
use App\Http\Requests\Products\FindSizeRequest;
use App\Http\Requests\Products\ReadProductRequest;
use App\Http\Requests\Products\SavePriceRequest;
use App\Http\Requests\Products\SaveProductRequest;
use App\Models\Product;
use App\Products\Fetch\FetchFailed;
use App\Products\Fetch\WebAddress;
use App\Products\ProductDrafts;
use App\Products\ProductValues;
use App\Products\SizeQuestion;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * @phpstan-import-type Draft from ProductDrafts
 */
class ProductController extends Controller
{
    /**
     * Read the product at an address. A page that was read before is fetched
     * again only when the user asks for it.
     */
    public function read(ReadProductRequest $request, ReadProductPage $reader, ProductDrafts $drafts, SaveProduct $products): JsonResponse
    {
        $user = $request->user();

        try {
            $address = WebAddress::parse($request->string('url')->toString());

            if (! $request->boolean('again')) {
                $product = $products->find($user, $address->url());

                if ($product !== null) {
                    return response()->json(['status' => 'stored', 'product' => $product->forEditor()]);
                }

                $draft = $drafts->find($user, $address->url());
            }

            return response()->json(['status' => 'read', 'reading' => $this->reading($draft ?? $reader->read($user, $address))]);
        } catch (FetchFailed $failure) {
            return response()->json(['status' => 'failed', 'reason' => $failure->reason->value]);
        }
    }

    /**
     * Ask the AI for the size on a page that was read and not saved yet.
     */
    public function findSize(FindSizeRequest $request, ProductDrafts $drafts, AiConnection $ai): JsonResponse
    {
        $draft = $drafts->find($request->user(), $request->string('url')->toString());

        if ($draft === null) {
            return response()->json(['message' => __('product.draft_gone')], 422);
        }

        return response()->json($ai->request($request->user(), SizeQuestion::about($draft['excerpt']))->forBrowser());
    }

    public function store(SaveProductRequest $request, SaveProduct $action): JsonResponse
    {
        $product = $action->create($request->user(), $request->address(), $request->values(), $request->photo(), $request->boolean('withoutPhoto'));

        return response()->json(['product' => $product->forEditor()]);
    }

    public function update(SaveProductRequest $request, Product $product, SaveProduct $action): JsonResponse
    {
        $product = $action->update($request->user(), $product, $request->boolean('isReadAgain'), $request->values(), $request->photo(), $request->boolean('withoutPhoto'));

        return response()->json(['product' => $product->forEditor()]);
    }

    /**
     * Change only the price, by hand or to what the page says now.
     */
    public function updatePrice(SavePriceRequest $request, Product $product, SaveProduct $action): JsonResponse
    {
        $product = $action->updatePrice($request->user(), $product, $request->boolean('isReadAgain'), $request->price(), $request->currency());

        return response()->json(['product' => $product->forEditor()]);
    }

    public function destroy(Product $product): Response
    {
        DB::transaction(fn () => $product->delete());

        return response()->noContent();
    }

    /**
     * The stored copy of the photo. It is private, like the product.
     */
    public function photo(Product $product): StreamedResponse
    {
        abort_if($product->image_path === null || ! Storage::exists($product->image_path), 404);

        return Storage::response($product->image_path, null, [
            'Content-Type' => 'image/webp',
            'Cache-Control' => 'private, max-age=31536000, immutable',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    /**
     * What the editor gets. The type is in `resources/js/editor/model/product.ts`.
     *
     * @param  Draft  $draft
     * @return array<string, mixed>
     */
    private function reading(array $draft): array
    {
        $values = array_fill_keys(array_diff(ProductValues::NAMES, ['photo']), null);

        return [
            'url' => $draft['url'],
            ...$values,
            ...$draft['values'],
            'price' => $draft['values']['price'][0] ?? null,
            'currency' => $draft['values']['price'][1] ?? null,
            'sources' => (object) $draft['sources'],
            'assign' => $draft['assign'],
            'notes' => $draft['notes'],
            'photoUrl' => $draft['photo'] === null ? null : "data:image/webp;base64,{$draft['photo']}",
            'readAt' => $draft['readAt'],
        ];
    }
}
