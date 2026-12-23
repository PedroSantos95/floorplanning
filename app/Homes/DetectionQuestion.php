<?php

namespace App\Homes;

use App\Ai\AiImage;
use App\Ai\AiRequest;

/**
 * The question to the AI about the walls, doors and windows on a plan image.
 * The same image gives the same question, so it is asked once. Where the image
 * lies and its scale are not part of it, so moving it does not cost a call.
 *
 * The prompt and the shape were tested in `docs/tests/plan-recognition`. The
 * answer is checked and tidied in `resources/js/editor/model/detection.ts`.
 */
final class DetectionQuestion
{
    /** Far more than a plan of a home has. */
    private const int MOST_ENTRIES = 500;

    private const string PROMPT = <<<'TEXT'
        This image is a floor plan, {width} x {height} pixels. Origin top left, x to the right, y down. Return its walls, doors and windows in pixels of this image.

        walls: the centre line of each wall from end to end, and its thickness. A straight wall is one segment: it runs on through its doors and windows and past walls that meet it. Walls that meet share the same corner point. Give angled walls their true angle.

        openings: each door and window, with the index of its wall in the list (from 0), its centre x, y on that wall and its width along the wall.

        Leave out furniture, fittings, stairs, railings, dimension lines and text. Return only what is drawn, never a guess.
        TEXT;

    /**
     * @param  string  $bytes  the stored file of a plan image
     */
    public static function about(string $bytes): AiRequest
    {
        PlanPicture::allowMemory();
        $image = AiImage::fromBytes($bytes, Limits::count('detectionSide'));

        return new AiRequest(
            purpose: 'plan-detection',
            prompt: strtr(self::PROMPT, ['{width}' => (string) $image->width, '{height}' => (string) $image->height]),
            shape: self::shape(),
            image: $image,
        );
    }

    /**
     * @return array<string, mixed>
     */
    private static function shape(): array
    {
        $number = ['type' => 'number'];

        return self::object([
            'walls' => self::listOf([
                'x1' => $number,
                'y1' => $number,
                'x2' => $number,
                'y2' => $number,
                'thickness' => $number,
            ]),
            'openings' => self::listOf([
                'type' => ['enum' => ['door', 'window']],
                'wall' => ['type' => 'integer', 'minimum' => 0],
                'x' => $number,
                'y' => $number,
                'width' => $number,
            ]),
        ]);
    }

    /**
     * @param  array<string, array<string, mixed>>  $properties
     * @return array<string, mixed>
     */
    private static function listOf(array $properties): array
    {
        return ['type' => 'array', 'maxItems' => self::MOST_ENTRIES, 'items' => self::object($properties)];
    }

    /**
     * @param  array<string, array<string, mixed>>  $properties
     * @return array<string, mixed>
     */
    private static function object(array $properties): array
    {
        return [
            'type' => 'object',
            'additionalProperties' => false,
            'required' => array_keys($properties),
            'properties' => $properties,
        ];
    }
}
