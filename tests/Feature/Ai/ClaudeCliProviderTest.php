<?php

namespace Tests\Feature\Ai;

use App\Ai\AiCallFailed;
use App\Ai\AiFailure;
use App\Ai\AiImage;
use App\Ai\AiRequest;
use App\Ai\ClaudeCliProvider;
use App\Ai\ToolResult;
use App\Ai\ToolRunner;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/**
 * The runner is always a made-up one, and the program is PHP, so nothing here
 * can reach the AI.
 */
class ClaudeCliProviderTest extends TestCase
{
    private const array SCHEMA = [
        'type' => 'object',
        'additionalProperties' => false,
        'properties' => ['word' => ['type' => 'string']],
    ];

    public function test_it_asks_with_the_fixed_options_and_gives_the_structured_answer(): void
    {
        $runner = $this->runner('{"type":"system","subtype":"init"}'."\n".'{"type":"result","is_error":false,"structured_output":{"word":"ready"}}'."\n");

        $answer = $this->provider($runner)->ask(new AiRequest('test', 'Say & "ready"', self::SCHEMA, 'From a page'));

        $this->assertEquals((object) ['word' => 'ready'], $answer);
        $this->assertSame(PHP_BINARY, $runner->command[0]);
        $this->assertSame(90, $runner->timeLimit);

        foreach ([
            ['--model', 'opus'], ['--effort', 'low'], ['--tools', ''], ['--setting-sources', ''],
            ['--json-schema', json_encode(self::SCHEMA)],
        ] as [$option, $value]) {
            $this->assertSame($value, $runner->command[array_search($option, $runner->command, true) + 1]);
        }

        foreach (['--print', '--safe-mode', '--restricted', '--strict-mcp-config', '--no-session-persistence'] as $option) {
            $this->assertContains($option, $runner->command);
        }

        // What was asked goes in as data and never on the command line.
        $this->assertStringNotContainsString('ready', implode(' ', $runner->command));
        $content = json_decode($runner->input, true)['message']['content'];
        $this->assertCount(1, $content);
        $this->assertStringStartsWith('Say & "ready"', $content[0]['text']);
        $this->assertStringContainsString("\nFrom a page\n", $content[0]['text']);
    }

    public function test_an_image_goes_in_with_the_message(): void
    {
        ob_start();
        imagepng(imagecreatetruecolor(4, 4));
        $image = AiImage::fromBytes((string) ob_get_clean(), 100);
        $runner = $this->runner('{"type":"result","is_error":false,"structured_output":{}}');

        $this->provider($runner)->ask(new AiRequest('test', 'Look', self::SCHEMA, image: $image));

        $content = json_decode($runner->input, true)['message']['content'];
        $this->assertSame(['type' => 'base64', 'media_type' => 'image/png', 'data' => $image->base64], $content[0]['source']);
        $this->assertSame('Look', $content[1]['text']);
    }

    #[DataProvider('failures')]
    public function test_everything_else_is_a_failure(ToolResult $result, AiFailure $reason): void
    {
        try {
            $this->provider($this->runner($result))->ask(new AiRequest('test', 'Read', self::SCHEMA));
            $this->fail('There was an answer.');
        } catch (AiCallFailed $error) {
            $this->assertSame($reason, $error->reason);
        }
    }

    /**
     * @return array<string, array{ToolResult, AiFailure}>
     */
    public static function failures(): array
    {
        $good = '{"type":"result","is_error":false,"structured_output":{"word":"ready"}}';

        return [
            'over the time limit' => [new ToolResult(-1, $good, '', true), AiFailure::TimeLimit],
            'not signed in' => [new ToolResult(1, '{"type":"result","is_error":true,"result":"Please run /login"}', '', false), AiFailure::Tool],
            'error with code 0' => [new ToolResult(0, '{"type":"result","is_error":true}', '', false), AiFailure::Tool],
            'answer with another code' => [new ToolResult(1, $good, '', false), AiFailure::Tool],
            'nothing' => [new ToolResult(0, '', 'crashed', false), AiFailure::Tool],
            'not JSON' => [new ToolResult(0, "Hello\n{", '', false), AiFailure::Tool],
            'only text' => [new ToolResult(0, '{"type":"result","is_error":false,"result":"ready"}', '', false), AiFailure::WrongShape],
        ];
    }

    public function test_it_is_available_only_when_the_program_is_there(): void
    {
        $runner = $this->runner('');

        $this->assertTrue($this->provider($runner)->available());

        foreach (['no-such-tool', 'C:/no/such/tool.exe', '/no/such/tool', base_path('composer.json')] as $command) {
            $provider = $this->provider($runner, $command);
            $this->assertFalse($provider->available(), $command);

            try {
                $provider->ask(new AiRequest('test', 'Read', self::SCHEMA));
                $this->fail('It ran.');
            } catch (AiCallFailed $error) {
                $this->assertSame(AiFailure::NotConnected, $error->reason);
            }
        }

        $this->assertSame([], $runner->command);
    }

    private function provider(ToolRunner $runner, string $command = PHP_BINARY): ClaudeCliProvider
    {
        return new ClaudeCliProvider($runner, $command, 'opus', 'low', 90);
    }

    /**
     * @return ToolRunner&object{command: list<string>, input: string, timeLimit: int}
     */
    private function runner(ToolResult|string $result): ToolRunner
    {
        return new class($result) implements ToolRunner
        {
            /** @var list<string> */
            public array $command = [];

            public string $input = '';

            public int $timeLimit = 0;

            public function __construct(private readonly ToolResult|string $result) {}

            public function run(array $command, string $input, int $timeLimit): ToolResult
            {
                [$this->command, $this->input, $this->timeLimit] = [$command, $input, $timeLimit];

                return $this->result instanceof ToolResult ? $this->result : new ToolResult(0, $this->result, '', false);
            }
        };
    }
}
