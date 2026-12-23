<?php

namespace App\Homes;

/**
 * Reads from the metadata of a JPEG how the camera was held, a number from 1 to
 * 8 as in the EXIF standard. 1 is upright. PHP can do this only with an
 * extension that not every installation has.
 */
final class JpegOrientation
{
    private const int TAG = 0x0112;

    public static function of(string $jpeg): int
    {
        $at = 2;

        // The parts before the picture itself: a marker and a length each.
        while (($part = self::unpack('Cff/Cmarker/nlength', $jpeg, $at, 4)) !== null) {
            if ($part['ff'] !== 0xFF || $part['marker'] === 0xDA || $part['length'] < 2) {
                break;
            }

            if ($part['marker'] === 0xE1 && substr($jpeg, $at + 4, 6) === "Exif\0\0") {
                return self::inExif(substr($jpeg, $at + 10, $part['length'] - 8));
            }

            $at += 2 + $part['length'];
        }

        return 1;
    }

    private static function inExif(string $exif): int
    {
        // Numbers have their lowest byte first (`II`) or last (`MM`).
        [$short, $long] = str_starts_with($exif, 'II') ? ['v', 'V'] : ['n', 'N'];
        $start = self::unpack("{$long}value", $exif, 4, 4)['value'] ?? 0;
        $count = self::unpack("{$short}value", $exif, $start, 2)['value'] ?? 0;

        for ($entry = 0; $entry < $count; $entry++) {
            $field = self::unpack("{$short}tag/{$short}type/{$long}count/{$short}value", $exif, $start + 2 + $entry * 12, 10);

            if ($field === null) {
                break;
            }

            if ($field['tag'] === self::TAG) {
                return $field['value'] >= 1 && $field['value'] <= 8 ? $field['value'] : 1;
            }
        }

        return 1;
    }

    /**
     * @return array<string, int>|null null when the data ends before that
     */
    private static function unpack(string $format, string $data, int $at, int $length): ?array
    {
        return $at + $length <= strlen($data) ? (unpack($format, $data, $at) ?: null) : null;
    }
}
