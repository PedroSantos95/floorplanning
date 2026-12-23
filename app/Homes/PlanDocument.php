<?php

namespace App\Homes;

/**
 * The plan of a home. The TypeScript side is `resources/js/editor/model/plan.ts`.
 */
final class PlanDocument implements HomeDocument
{
    /**
     * Raise this only when stored plans need converting. A new optional field
     * does not need it.
     */
    public const int SCHEMA = 1;

    /**
     * @return array{schema: int, vertices: list<mixed>, walls: list<mixed>, openings: list<mixed>}
     */
    public static function empty(): array
    {
        return ['schema' => self::SCHEMA, 'vertices' => [], 'walls' => [], 'openings' => []];
    }

    public static function key(): string
    {
        return 'plan';
    }

    public static function rules(): array
    {
        [$firstYear, $lastYear] = Limits::range('sunYear');

        return [
            'plan' => ['required', 'array:schema,vertices,walls,openings,rooms,sun'],
            'plan.schema' => ['required', 'integer:strict', 'in:'.self::SCHEMA],
            'plan.vertices' => ['present', 'list', 'max:'.Limits::count('vertices')],
            'plan.walls' => ['present', 'list', 'max:'.Limits::count('walls')],
            'plan.openings' => ['present', 'list', 'max:'.Limits::count('openings')],
            // Plans from before rooms had names do not have it.
            'plan.rooms' => ['sometimes', 'list', 'max:'.Limits::count('rooms')],
            // Holds only what the user has set, so every value may be missing.
            // An empty object would come back from the database as a list.
            'plan.sun' => ['sometimes', 'array:northDeg,latitude,longitude,date,timeMinutes', 'min:1'],
            'plan.sun.northDeg' => ['sometimes', 'integer:strict', Limits::between('northDeg')],
            'plan.sun.latitude' => ['required_with:plan.sun.longitude', 'numeric:strict', Limits::between('latitude')],
            'plan.sun.longitude' => ['required_with:plan.sun.latitude', 'numeric:strict', Limits::between('longitude')],
            'plan.sun.date' => ['sometimes', 'string', 'date_format:Y-m-d', "after_or_equal:{$firstYear}-01-01", "before_or_equal:{$lastYear}-12-31"],
            'plan.sun.timeMinutes' => ['sometimes', 'integer:strict', Limits::between('timeMinutes')],
        ];
    }

    public static function entryRules(): array
    {
        return [
            'plan.vertices' => [
                '' => ['array:id,x,y'],
                'id' => ['required', 'string', 'uuid'],
                'x' => Limits::millimetres('coordinate'),
                'y' => Limits::millimetres('coordinate'),
            ],
            'plan.walls' => [
                '' => ['array:id,start,end,thickness,height'],
                'id' => ['required', 'string', 'uuid'],
                'start' => ['required', 'string', 'uuid'],
                'end' => ['required', 'string', 'uuid'],
                'thickness' => Limits::millimetres('wallThickness'),
                'height' => Limits::millimetres('wallHeight'),
            ],
            'plan.openings' => [
                '' => ['array:id,wallId,type,offset,width,height,sill,hinge,swing'],
                'id' => ['required', 'string', 'uuid'],
                'wallId' => ['required', 'string', 'uuid'],
                'type' => ['required', 'string', 'in:door,window'],
                // The length of the wall is the real limit, see problems().
                'offset' => ['required', 'integer:strict', 'min:0'],
                'width' => Limits::millimetres('openingWidth'),
                'height' => Limits::millimetres('openingHeight'),
                'sill' => Limits::millimetres('openingSill'),
                // Only doors have these two, see problems().
                'hinge' => ['sometimes', 'string', 'in:left,right'],
                'swing' => ['sometimes', 'string', 'in:left,right'],
            ],
            'plan.rooms' => [
                '' => ['array:id,x,y,name'],
                'id' => ['required', 'string', 'uuid'],
                'x' => Limits::millimetres('coordinate'),
                'y' => Limits::millimetres('coordinate'),
                'name' => ['required', 'string', 'max:'.Limits::count('roomName')],
            ],
        ];
    }

    public static function problems(array $document): array
    {
        $problems = [
            ...DuplicateIds::problems('plan.vertices', $document['vertices']),
            ...DuplicateIds::problems('plan.walls', $document['walls']),
            ...DuplicateIds::problems('plan.openings', $document['openings']),
            ...DuplicateIds::problems('plan.rooms', $document['rooms'] ?? []),
        ];

        $vertices = array_column($document['vertices'], null, 'id');

        foreach ($document['walls'] as $index => $wall) {
            foreach (['start', 'end'] as $side) {
                if (! isset($vertices[$wall[$side]])) {
                    $problems["plan.walls.{$index}.{$side}"] = __('homes.invalid_vertex');
                }
            }

            if ($wall['start'] === $wall['end']) {
                $problems["plan.walls.{$index}.end"] = __('homes.invalid_wall');
            }
        }

        return [...$problems, ...self::openingProblems($document, $vertices)];
    }

    /**
     * The same rules as in `resources/js/editor/model/openings.ts`. A plan the
     * editor allows must pass here, or it cannot be saved.
     *
     * @param  array<mixed>  $document
     * @param  array<string, array{id: string, x: int, y: int}>  $vertices
     * @return array<string, string>
     */
    private static function openingProblems(array $document, array $vertices): array
    {
        $problems = [];
        $walls = array_column($document['walls'], null, 'id');
        $byWall = [];

        foreach ($document['openings'] as $index => $opening) {
            $path = "plan.openings.{$index}";
            $isDoor = $opening['type'] === 'door';
            $wall = $walls[$opening['wallId']] ?? null;

            if ($isDoor && (! isset($opening['hinge'], $opening['swing']) || $opening['sill'] !== 0)) {
                $problems["{$path}.type"] = __('homes.invalid_door');
            }

            if (! $isDoor && (array_key_exists('hinge', $opening) || array_key_exists('swing', $opening))) {
                $problems["{$path}.type"] = __('homes.invalid_window');
            }

            if ($wall === null) {
                $problems["{$path}.wallId"] = __('homes.invalid_opening_wall');

                continue;
            }

            if ($wall['height'] < $opening['sill'] + $opening['height']) {
                $problems["{$path}.height"] = __('homes.invalid_opening_height');
            }

            $start = $vertices[$wall['start']] ?? null;
            $end = $vertices[$wall['end']] ?? null;

            if ($start !== null && $end !== null) {
                $length = sqrt(($end['x'] - $start['x']) ** 2 + ($end['y'] - $start['y']) ** 2);

                if ($opening['offset'] < $opening['width'] / 2 || $length < $opening['offset'] + $opening['width'] / 2) {
                    $problems["{$path}.offset"] = __('homes.invalid_opening_end');
                }
            }

            $byWall[$opening['wallId']][$index] = $opening;
        }

        foreach ($byWall as $openings) {
            uasort($openings, fn (array $a, array $b): int => $a['offset'] <=> $b['offset']);
            $previous = null;

            // In this order, only neighbours need comparing.
            foreach ($openings as $index => $opening) {
                if ($previous !== null && 2 * ($opening['offset'] - $previous['offset']) < $opening['width'] + $previous['width']) {
                    $problems["plan.openings.{$index}.offset"] = __('homes.invalid_opening_overlap');
                }

                $previous = $opening;
            }
        }

        return $problems;
    }
}
