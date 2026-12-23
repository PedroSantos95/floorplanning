<?php

namespace Tests;

use GdImage;

/**
 * Draws synthetic plan images, and files that only look like one.
 */
final class PlanPictures
{
    /**
     * White paper with the outline of a room.
     *
     * @param  'png'|'jpg'|'webp'|'gif'  $type
     */
    public static function plan(string $type, int $width = 120, int $height = 80): string
    {
        $picture = imagecreatetruecolor($width, $height);
        imagefill($picture, 0, 0, 0xFFFFFF);
        imagerectangle($picture, 10, 10, $width - 11, $height - 11, 0x222222);

        return self::encode($picture, $type);
    }

    /**
     * A photo of 40 by 20 pixels, white with a dark top left quarter. Its
     * metadata holds how the camera was held and a text for a location.
     */
    public static function photo(int $orientation): string
    {
        $picture = imagecreatetruecolor(40, 20);
        imagefill($picture, 0, 0, 0xFFFFFF);
        imagefilledrectangle($picture, 0, 0, 19, 9, 0x000000);

        // Two fields: the orientation, and a comment that starts at byte 38.
        $place = "SECRET-PLACE 41.1496 N 8.6109 W\0";
        $exif = 'MM'.pack('nN', 42, 8).pack('n', 2)
            .pack('nnNnn', 0x0112, 3, 1, $orientation, 0)
            .pack('nnNN', 0x010E, 2, strlen($place), 38)
            .pack('N', 0).$place;
        $part = "Exif\0\0".$exif;

        $jpeg = self::encode($picture, 'jpg');

        return substr($jpeg, 0, 2)."\xFF\xE1".pack('n', strlen($part) + 2).$part.substr($jpeg, 2);
    }

    /**
     * A PNG of a few bytes whose header gives this size.
     */
    public static function pngThatClaims(int $width, int $height): string
    {
        $part = fn (string $name, string $data): string => pack('N', strlen($data)).$name.$data.pack('N', crc32($name.$data));

        return "\x89PNG\r\n\x1A\n"
            .$part('IHDR', pack('NNCCCCC', $width, $height, 8, 2, 0, 0, 0))
            .$part('IDAT', (string) gzcompress("\0"))
            .$part('IEND', '');
    }

    /**
     * @param  'png'|'jpg'|'webp'|'gif'  $type
     */
    public static function encode(GdImage $picture, string $type): string
    {
        ob_start();

        match ($type) {
            'png' => imagepng($picture),
            'jpg' => imagejpeg($picture, null, 95),
            'webp' => imagewebp($picture),
            'gif' => imagegif($picture),
        };

        return (string) ob_get_clean();
    }
}
