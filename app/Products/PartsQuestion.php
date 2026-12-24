<?php

namespace App\Products;

use App\Ai\AiImage;
use App\Ai\AiRequest;
use App\Models\Product;
use App\Products\Parts\CheckedParts;
use Illuminate\Support\Facades\Storage;

/**
 * The question to the AI for the shapes that a product is built from. The same
 * photo, name and sizes give the same question, so it is asked once.
 *
 * The prompt and the shape were tested in `docs/tests/parts-list`. The answer is
 * checked in App\Products\Parts\CheckedParts.
 */
final class PartsQuestion
{
    /** The longest side of the photo as sent, in pixels. */
    private const int SIDE = 1024;

    private const string PROMPT = <<<'TEXT'
        Look at the product photo in the image. Describe this piece of furniture as a list of simple 3D shapes, so that a program can build a clean, simplified model that a person would recognise as this product. The material is the name of the product.

        Real size: {width} mm wide, {depth} mm deep, {height} mm high.

        Coordinates are millimetres inside a box of exactly that size:

        - x goes from 0 (left, seen from the front) to {width} (right).
        - y goes from 0 (the floor) to {height} (the top).
        - z goes from 0 (the back) to {depth} (the front).

        Every part must stay inside this box, including after rotation. Together the parts must reach all six sides of the box.

        Each part has:

        - `name`: a short label.
        - `shape`: one of the shapes below.
        - `size`: full extent in mm along x, y and z, before rotation.
        - `position`: the part's origin in mm. Its rotation turns around this point.
        - `rotation`: degrees around x, y and z, as a three.js Euler angle in XYZ order. Use [0, 0, 0] when not rotated.
        - `color`: `#rrggbb`, the colour of the material as seen in the photo under neutral light.
        - `radius`: see the shapes. Use 0 where it is not mentioned.
        - `points`: see the shapes. Use [] where it is not mentioned.

        Shapes:

        - `box`: centred on its position.
        - `rounded_box`: a box centred on its position, with edges rounded by `radius` mm. Use it for cushions and upholstery.
        - `cylinder`: upright along y, centred on its position. Different x and z sizes give an oval.
        - `cone`: upright along y, centred on its position. The base has the full size and `radius` is the radius of the top in mm, so 0 gives a point and a larger value a tapered leg.
        - `sphere`: centred on its position. Different sizes give an ellipsoid.
        - `lathe`: a profile turned around the y axis. `points` are [distance from the axis, height] in mm, from bottom to top, with height counted from the position.
        - `tube`: a round bar of `radius` mm along a smooth curve through `points`, which are [x, y, z] offsets in mm from the position. With position [0, 0, 0] the points are plain box coordinates. The bar is `radius` thick on every side of the curve, so keep the points at least that far from the box sides. Two points give a straight bar.
        - `extrude`: a flat outline in the x-y plane, `points` as [x, y] offsets in mm from the position, given in order around the outline and not repeating the first. It is as thick as the z value of `size`, half on each side of the position.

        Use at most {most} parts. Spend them on what makes this product recognisable: its proportions, silhouette, legs, visible gaps and seams. Leave out anything that is not part of the product, such as objects on it, cushions from another product, the floor and the wall. Give hidden sides a sensible form.
        TEXT;

    /** Nothing without a photo, or when its file is gone. */
    public static function about(Product $product): ?AiRequest
    {
        $photo = $product->image_path === null ? null : Storage::get($product->image_path);

        if ($photo === null) {
            return null;
        }

        return new AiRequest(
            purpose: 'parts-list',
            prompt: strtr(self::PROMPT, [
                '{width}' => (string) $product->width_mm,
                '{depth}' => (string) $product->depth_mm,
                '{height}' => (string) $product->height_mm,
                '{most}' => (string) CheckedParts::MOST_PARTS,
            ]),
            shape: CheckedParts::shape(),
            material: $product->name,
            image: AiImage::fromBytes($photo, self::SIDE),
        );
    }
}
