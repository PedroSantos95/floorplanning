<?php

namespace Tests\Unit\Ai;

use App\Ai\AnswerShape;
use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class AnswerShapeTest extends TestCase
{
    private const array SCHEMA = [
        'type' => 'object',
        'additionalProperties' => false,
        'required' => ['kind', 'width', 'colour', 'points'],
        'properties' => [
            'kind' => ['type' => 'string', 'enum' => ['door', 'window']],
            'width' => ['type' => ['integer', 'null'], 'minimum' => 1, 'maximum' => 9000],
            'colour' => ['type' => 'string', 'pattern' => '^#[0-9a-f]{6}$'],
            'points' => ['type' => 'array', 'minItems' => 1, 'maxItems' => 2, 'items' => ['type' => 'number']],
            'note' => ['type' => 'string', 'minLength' => 2, 'maxLength' => 5],
        ],
    ];

    private const array GOOD = ['kind' => 'door', 'width' => 800, 'colour' => '#ffffff', 'points' => [1, 2.5]];

    /**
     * @param  array<string, mixed>  $change
     */
    #[DataProvider('answersThatFit')]
    public function test_it_accepts_an_answer_that_fits(array $change): void
    {
        $this->assertNull($this->problem([...self::GOOD, ...$change]));
    }

    /**
     * @return array<string, array{array<string, mixed>}>
     */
    public static function answersThatFit(): array
    {
        return [
            'as it is' => [[]],
            'no width' => [['width' => null]],
            'a whole number with a decimal point' => [['width' => 80.0]],
            'an optional key' => [['note' => 'été']],
        ];
    }

    /**
     * @param  array<string, mixed>  $change
     */
    #[DataProvider('answersThatDoNotFit')]
    public function test_it_names_what_does_not_fit(array $change, string $problem): void
    {
        $this->assertSame($problem, $this->problem([...self::GOOD, ...$change]));
    }

    /**
     * @return array<string, array{array<string, mixed>, string}>
     */
    public static function answersThatDoNotFit(): array
    {
        return [
            'not in the list' => [['kind' => 'arch'], 'answer.kind is not one of the allowed values'],
            'number as text' => [['width' => '800'], 'answer.width has the wrong type'],
            'not whole' => [['width' => 80.5], 'answer.width has the wrong type'],
            'too small' => [['width' => 0], 'answer.width is out of range'],
            'too large' => [['width' => 9001], 'answer.width is out of range'],
            'missing value' => [['colour' => null], 'answer.colour has the wrong type'],
            'wrong pattern' => [['colour' => "#ffffff\n"], 'answer.colour does not match its pattern'],
            'empty list' => [['points' => []], 'answer.points has the wrong number of entries'],
            'long list' => [['points' => [1, 2, 3]], 'answer.points has the wrong number of entries'],
            'wrong entry' => [['points' => [1, 'x']], 'answer.points[1] has the wrong type'],
            'object for a list' => [['points' => ['x' => 1]], 'answer.points has the wrong type'],
            'short text' => [['note' => 'a'], 'answer.note has the wrong length'],
            'long text' => [['note' => 'abcdef'], 'answer.note has the wrong length'],
            'unknown key' => [['script' => 'x'], 'answer has an unknown key'],
        ];
    }

    public function test_it_names_a_missing_key_and_refuses_what_is_not_an_object(): void
    {
        $this->assertSame('answer.kind is missing', $this->problem([]));

        foreach ([null, 'text', 3, true, [1]] as $answer) {
            $this->assertSame('answer has the wrong type', (new AnswerShape(self::SCHEMA))->problem($answer));
        }
    }

    /**
     * @param  array<string, mixed>  $schema
     */
    #[DataProvider('schemasThatPromiseTooMuch')]
    public function test_a_shape_that_would_not_be_checked_is_refused(array $schema): void
    {
        $this->expectException(InvalidArgumentException::class);

        new AnswerShape($schema);
    }

    /**
     * @return array<string, array{array<string, mixed>}>
     */
    public static function schemasThatPromiseTooMuch(): array
    {
        $with = fn (array $property): array => [[
            'type' => 'object',
            'additionalProperties' => false,
            'properties' => ['x' => $property],
        ]];

        return [
            'not an object' => [['type' => 'array', 'items' => ['type' => 'string']]],
            'other keys allowed' => [['type' => 'object', 'properties' => []]],
            'requires what it does not know' => [[...$with(['type' => 'string'])[0], 'required' => ['y']]],
            'unknown keyword' => $with(['type' => 'string', 'format' => 'uri']),
            'unknown type' => $with(['type' => 'text']),
            'no type' => $with(['minimum' => 1]),
            'list of anything' => $with(['type' => 'array']),
            'nested' => $with(['type' => 'array', 'items' => ['type' => 'object', 'properties' => []]]),
        ];
    }

    public function test_the_recorded_answers_of_the_two_experiments_fit_their_schemas(): void
    {
        $tests = dirname(__DIR__, 3).'/docs/tests';

        $this->assertRecorded("{$tests}/plan-recognition/schema.json", "{$tests}/plan-recognition/answers/*.json");
        $this->assertRecorded("{$tests}/parts-list/answer.schema.json", "{$tests}/parts-list/products/*/answer-*.json", 'parts');
    }

    private function assertRecorded(string $schema, string $answers, ?string $only = null): void
    {
        $shape = new AnswerShape(json_decode((string) file_get_contents($schema), true));
        $files = glob($answers) ?: [];
        $this->assertNotEmpty($files);

        foreach ($files as $file) {
            $answer = json_decode((string) file_get_contents($file));
            $this->assertNull($shape->problem($only === null ? $answer : (object) [$only => $answer->{$only}]), $file);
        }
    }

    /**
     * @param  array<string, mixed>  $answer
     */
    private function problem(array $answer): ?string
    {
        return (new AnswerShape(self::SCHEMA))->problem(json_decode((string) json_encode((object) $answer)));
    }
}
