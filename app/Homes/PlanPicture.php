<?php

namespace App\Homes;

use GdImage;

/**
 * An uploaded picture, drawn anew and ready to store.
 *
 * Drawing it anew leaves behind everything that is not a pixel, such as the
 * place where a photo was taken, and anything a crafted file carries.
 */
final readonly class PlanPicture
{
    private const array TYPES = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp'];

    /** Large enough for the pixel limit: about 4 bytes for each pixel. */
    private const int MEMORY_BYTES = 512 * 1024 * 1024;

    private function __construct(
        public string $bytes,
        public string $extension,
        /** The pixels of `bytes`, which can be fewer than were uploaded. */
        public int $width,
        public int $height,
    ) {}

    /**
     * @throws PlanPictureRefused when it is not a picture that is accepted
     */
    public static function fromUpload(string $bytes): self
    {
        if (strlen($bytes) > Limits::count('planImageBytes')) {
            throw new PlanPictureRefused('too_large');
        }

        // The name of the file and what the browser says about it do not count.
        [$width, $height, $type] = @getimagesizefromstring($bytes) ?: [0, 0, 0];
        $extension = self::TYPES[$type] ?? null;

        if ($extension === null || $width < 1 || $height < 1) {
            throw new PlanPictureRefused('not_an_image');
        }

        // A small file can say that it has a huge number of pixels, so this
        // comes before anything reads them.
        if ($width * $height > Limits::count('planImagePixels')) {
            throw new PlanPictureRefused('too_many_pixels');
        }

        self::allowMemory();
        $picture = @imagecreatefromstring($bytes);

        if (! $picture instanceof GdImage) {
            throw new PlanPictureRefused('not_an_image');
        }

        $picture = self::onPaper($picture);

        if ($extension === 'jpg') {
            $picture = self::upright($picture, JpegOrientation::of($bytes));
        }

        $encoded = self::encode($picture, $extension);

        // A photo saved as PNG can grow far beyond what was uploaded.
        if (strlen($encoded) > Limits::count('planImageBytes')) {
            $extension = 'jpg';
            $encoded = self::encode($picture, $extension);
        }

        return new self($encoded, $extension, imagesx($picture), imagesy($picture));
    }

    /**
     * Draw the picture on white, not larger than the longest side allowed.
     */
    private static function onPaper(GdImage $picture): GdImage
    {
        [$width, $height] = [imagesx($picture), imagesy($picture)];
        $scale = min(1, Limits::count('planImageSide') / max($width, $height));
        $newWidth = max(1, (int) round($width * $scale));
        $newHeight = max(1, (int) round($height * $scale));

        $paper = imagecreatetruecolor($newWidth, $newHeight);
        imagefill($paper, 0, 0, (int) imagecolorallocate($paper, 255, 255, 255));

        // Resampling takes ten times as long, and changes nothing at this size.
        $scale === 1
            ? imagecopy($paper, $picture, 0, 0, 0, 0, $width, $height)
            : imagecopyresampled($paper, $picture, 0, 0, 0, 0, $newWidth, $newHeight, $width, $height);

        return $paper;
    }

    /**
     * Turn a photo the way its camera says it should be seen.
     */
    private static function upright(GdImage $picture, int $orientation): GdImage
    {
        // Counterclockwise, as GD turns.
        $degrees = match ($orientation) {
            3, 4 => 180,
            5, 6 => 270,
            7, 8 => 90,
            default => 0,
        };

        if ($degrees !== 0) {
            $picture = imagerotate($picture, $degrees, 0) ?: $picture;
        }

        if (in_array($orientation, [2, 4, 5, 7], true)) {
            imageflip($picture, IMG_FLIP_HORIZONTAL);
        }

        return $picture;
    }

    private static function encode(GdImage $picture, string $extension): string
    {
        ob_start();

        match ($extension) {
            'png' => imagepng($picture),
            'webp' => imagewebp($picture, null, 90),
            default => imagejpeg($picture, null, 88),
        };

        return (string) ob_get_clean();
    }

    /**
     * Call it before a picture of up to the pixel limit is read.
     */
    public static function allowMemory(): void
    {
        $limit = ini_parse_quantity((string) ini_get('memory_limit'));

        if ($limit > 0 && $limit < self::MEMORY_BYTES) {
            ini_set('memory_limit', (string) self::MEMORY_BYTES);
        }
    }
}
