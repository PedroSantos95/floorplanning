<?php

namespace App\Ai;

use GdImage;
use InvalidArgumentException;

/**
 * An image made ready to send: a JPEG or PNG without metadata that is not
 * larger than the caller allows. `width` and `height` are those of the image as
 * sent, so a feature can name them in its prompt.
 *
 * The rotation in the metadata of a photo is not applied. Give an upright image.
 */
final readonly class AiImage
{
    /** More detail than this is not read by the AI. */
    public const int LARGEST_SIDE = 1568;

    /** Reading an image takes about 5 bytes of memory for each pixel. */
    private const int MOST_PIXELS = 40_000_000;

    private function __construct(
        public string $mediaType,
        public string $base64,
        public int $width,
        public int $height,
        /** Of the image as given and the size asked for. */
        public string $fingerprint,
    ) {}

    /**
     * @param  string  $bytes  a JPEG, PNG or WebP file
     * @param  int  $maxSide  the longest side to send, in pixels
     *
     * @throws InvalidArgumentException when it is not such an image or too large to read
     */
    public static function fromBytes(string $bytes, int $maxSide): self
    {
        if ($maxSide < 1 || $maxSide > self::LARGEST_SIDE) {
            throw new InvalidArgumentException('The longest side must be 1 to '.self::LARGEST_SIDE.' pixels.');
        }

        [$width, $height, $type] = @getimagesizefromstring($bytes) ?: [0, 0, 0];

        if (! in_array($type, [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true) || $width < 1 || $height < 1) {
            throw new InvalidArgumentException('Not a JPEG, PNG or WebP image.');
        }

        if ($width * $height > self::MOST_PIXELS) {
            throw new InvalidArgumentException('The image has too many pixels.');
        }

        $image = @imagecreatefromstring($bytes);

        if (! $image instanceof GdImage) {
            throw new InvalidArgumentException('The image cannot be read.');
        }

        $scale = min(1, $maxSide / max($width, $height));
        $sentWidth = max(1, (int) round($width * $scale));
        $sentHeight = max(1, (int) round($height * $scale));

        // Transparent parts become white, as on paper.
        $sent = imagecreatetruecolor($sentWidth, $sentHeight);
        imagefill($sent, 0, 0, (int) imagecolorallocate($sent, 255, 255, 255));
        imagecopyresampled($sent, $image, 0, 0, 0, 0, $sentWidth, $sentHeight, $width, $height);

        // Drawings stay sharp as PNG.
        $png = $type === IMAGETYPE_PNG;
        ob_start();
        $png ? imagepng($sent) : imagejpeg($sent, null, 88);

        return new self(
            $png ? 'image/png' : 'image/jpeg',
            base64_encode((string) ob_get_clean()),
            $sentWidth,
            $sentHeight,
            hash('sha256', $maxSide.':'.$bytes),
        );
    }
}
