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
        return [
            'plan' => ['required', 'array:schema,vertices,walls,openings'],
            'plan.schema' => ['required', 'integer:strict', 'in:'.self::SCHEMA],
            'plan.vertices' => ['present', 'list', 'max:'.Limits::count('vertices')],
            'plan.walls' => ['present', 'list', 'max:'.Limits::count('walls')],
            // Doors and windows are not built yet, so the list has to be empty.
            'plan.openings' => ['present', 'list', 'max:0'],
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
        ];
    }

    public static function problems(array $document): array
    {
        $problems = [
            ...DuplicateIds::problems('plan.vertices', $document['vertices']),
            ...DuplicateIds::problems('plan.walls', $document['walls']),
        ];

        $vertices = array_fill_keys(array_column($document['vertices'], 'id'), true);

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

        return $problems;
    }
}
