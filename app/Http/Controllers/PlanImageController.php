<?php

namespace App\Http\Controllers;

use App\Actions\Homes\SaveDocument;
use App\Actions\Homes\StorePlanImage;
use App\Homes\PlanPicture;
use App\Homes\PlanPictureRefused;
use App\Http\Requests\Homes\SavePlacementRequest;
use App\Http\Requests\Homes\UploadPlanImageRequest;
use App\Models\Home;
use App\Models\PlanImage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Response as BaseResponse;

class PlanImageController extends Controller
{
    /**
     * Store an uploaded image and answer with what the editor needs to show it.
     */
    public function store(UploadPlanImageRequest $request, Home $home, StorePlanImage $action): JsonResponse
    {
        try {
            $picture = PlanPicture::fromUpload($request->getContent());
        } catch (PlanPictureRefused $refused) {
            throw ValidationException::withMessages(['image' => $refused->getMessage()]);
        }

        $image = $action->store(
            $home,
            $picture,
            $request->x(),
            $request->y(),
            $request->replaces(),
        );

        return response()->json(['planImage' => $image->forEditor()], 201);
    }

    /**
     * Send the image itself. The browser may keep it but asks every time
     * whether it may still show it, so that signing out ends the access.
     */
    public function show(Request $request, Home $home, PlanImage $planImage): BaseResponse
    {
        $disk = Storage::disk(PlanImage::DISK);
        abort_unless($disk->exists($planImage->path), 404);

        $response = $disk->response($planImage->path, headers: ['X-Content-Type-Options' => 'nosniff']);
        // The file of an image never changes. Another one gets another path.
        $response->setCache(['private' => true, 'no_cache' => true, 'etag' => hash('sha256', $planImage->path)]);
        $response->isNotModified($request);

        return $response;
    }

    /**
     * Save how the image lies and answer with the version that is now stored.
     */
    public function savePlacement(SavePlacementRequest $request, Home $home, PlanImage $planImage, SaveDocument $action): JsonResponse
    {
        return response()->json([
            'version' => $action->save($planImage, $request::type(), $request->document(), $request->version()),
        ]);
    }

    /**
     * Remove the image and its file.
     */
    public function destroy(Home $home, PlanImage $planImage): Response
    {
        $planImage->delete();
        $home->touch();
        Storage::disk(PlanImage::DISK)->delete($planImage->path);

        return response()->noContent();
    }
}
