<?php

namespace Tests\Feature\Ai;

use App\Ai\LocalToolRunner;
use App\Ai\ToolResult;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Runs small PHP scripts in place of the AI tool.
 */
class LocalToolRunnerTest extends TestCase
{
    public function test_arguments_and_input_arrive_unchanged_and_nothing_runs_in_a_shell(): void
    {
        $arguments = ['', 'a "quoted" text', '{"a":"b\\\\"}', '& echo hacked', '$(whoami) `id`', '%PATH%', 'ends with \\', "two\nlines", 'été'];
        $input = "first\nsecond é";

        $result = $this->runScript(
            'echo json_encode([array_slice($argv, 1), stream_get_contents(STDIN)]); fwrite(STDERR, "warned"); exit(3);',
            $arguments,
            $input,
        );

        $this->assertSame([$arguments, $input], json_decode($result->output, true));
        $this->assertSame('warned', $result->errors);
        $this->assertSame(3, $result->exitCode);
        $this->assertFalse($result->stopped);
    }

    public function test_it_runs_in_an_empty_folder_that_is_gone_afterwards(): void
    {
        $result = $this->runScript('echo json_encode([getcwd(), scandir(".")]);');
        [$folder, $files] = json_decode($result->output, true);

        $this->assertSame(['.', '..'], $files);
        $this->assertNotSame(base_path(), $folder);
        $this->assertDirectoryDoesNotExist(dirname($folder));
    }

    public function test_keys_and_the_settings_of_the_app_are_not_passed_on(): void
    {
        $names = ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_TEST', 'APP_KEY', 'DB_PASSWORD'];
        $before = array_map(getenv(...), array_combine($names, $names));

        try {
            foreach ($names as $name) {
                putenv("{$name}=secret");
            }

            $passed = json_decode($this->runScript('echo json_encode(getenv());')->output, true);
        } finally {
            foreach ($before as $name => $value) {
                putenv($value === false ? $name : "{$name}={$value}");
            }
        }

        $this->assertNotContains('secret', $passed);
        $this->assertNotEmpty(array_intersect(['PATH', 'Path'], array_keys($passed)));
    }

    public function test_over_the_time_limit_it_stops_the_program_and_what_that_started(): void
    {
        $beat = sys_get_temp_dir().'/ai-beat-'.Str::random(12);
        // The program starts a second one, which writes the time until it is stopped.
        $child = 'while (true) { file_put_contents($argv[1], getmypid()." ".hrtime(true)); usleep(20000); }';
        $script = '$p = proc_open([PHP_BINARY, "-r", $argv[1], $argv[2]], [], $pipes); echo "started"; sleep(60);';

        try {
            $started = hrtime(true);
            $result = $this->runScript($script, [$child, $beat], limit: 2);
            $seconds = (hrtime(true) - $started) / 1e9;

            $this->assertTrue($result->stopped);
            $this->assertSame('started', $result->output);
            $this->assertLessThan(15, $seconds);
            $this->assertFileExists($beat);

            usleep(300_000);
            $last = File::get($beat);
            usleep(500_000);
            $this->assertSame($last, File::get($beat), 'The second program is still running.');
        } finally {
            File::delete($beat);
        }
    }

    /**
     * @param  list<string>  $arguments
     */
    private function runScript(string $script, array $arguments = [], string $input = '', int $limit = 20): ToolResult
    {
        return (new LocalToolRunner)->run([PHP_BINARY, '-r', $script, '--', ...$arguments], $input, $limit);
    }
}
