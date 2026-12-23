<?php

namespace App\Products;

use GdImage;

/**
 * Makes the small copy of a product photo that is stored. The copy is drawn
 * anew, so nothing of the original file is left but its picture: no place or
 * camera, and nothing hidden behind the picture.
 */
final class ProductPhoto
{
    /** The longest side of the copy, in pixels. */
    public const int SIDE = 800;

    /** A small file can unpack to a picture that fills the memory. */
    private const int MAX_PIXELS = 24_000_000;

    private const array TYPES = [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP, IMAGETYPE_GIF, IMAGETYPE_AVIF];

    /** The copy as a WebP file, or nothing when the bytes are no picture. */
    public static function copy(string $bytes): ?string
    {
        // Broken pictures give warnings besides the answer.
        $info = @getimagesizefromstring($bytes);

        if ($info === false || ! in_array($info[2], self::TYPES, true) || $info[0] < 1 || $info[1] < 1 || $info[0] * $info[1] > self::MAX_PIXELS) {
            return null;
        }

        $picture = @imagecreatefromstring($bytes);

        if ($picture === false) {
            return null;
        }

        $scale = min(1, self::SIDE / max(imagesx($picture), imagesy($picture)));
        $width = max(1, (int) round(imagesx($picture) * $scale));
        $height = max(1, (int) round(imagesy($picture) * $scale));

        $copy = imagecreatetruecolor($width, $height);
        imagealphablending($copy, false);
        imagesavealpha($copy, true);
        imagecopyresampled($copy, $picture, 0, 0, 0, 0, $width, $height, imagesx($picture), imagesy($picture));

        ob_start();
        $isDone = imagewebp(self::upright($copy, $bytes, $info[2]), null, 82);
        $file = (string) ob_get_clean();

        return $isDone && $file !== '' ? $file : null;
    }

    /** Cameras store how they were held beside the picture, which is dropped. */
    private static function upright(GdImage $picture, string $bytes, int $type): GdImage
    {
        if ($type !== IMAGETYPE_JPEG || ! function_exists('exif_read_data')) {
            return $picture;
        }

        $stream = fopen('php://memory', 'r+b');

        if ($stream === false) {
            return $picture;
        }

        fwrite($stream, $bytes);
        rewind($stream);
        $exif = @exif_read_data($stream);
        fclose($stream);

        $angle = match ($exif['Orientation'] ?? 1) {
            3 => 180,
            6 => 270,
            8 => 90,
            default => 0,
        };

        return $angle === 0 ? $picture : (imagerotate($picture, $angle, 0) ?: $picture);
    }
}
