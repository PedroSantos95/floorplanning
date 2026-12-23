<?php

namespace App\Ai;

use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Starts the program itself, without a shell, in an empty folder that is
 * removed afterwards. Over the time limit it stops the program with everything
 * the program has started.
 */
final class LocalToolRunner implements ToolRunner
{
    /**
     * The only variables the program gets. It needs them to find its files and
     * its sign-in. Everything else stays here: the app's own keys and passwords,
     * API keys, and settings inherited from a terminal.
     */
    private const array ENVIRONMENT = [
        'PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TZ', 'TMPDIR', 'TEMP', 'TMP',
        'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS',
        'USERNAME', 'USERPROFILE', 'USERDOMAIN', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA',
        'PROGRAMFILES', 'PROGRAMFILES(X86)', 'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC', 'PATHEXT',
        'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS',
    ];

    public function run(array $command, string $input, int $timeLimit): ToolResult
    {
        $folder = sys_get_temp_dir().DIRECTORY_SEPARATOR.'ai-call-'.Str::random(20);
        // Files instead of pipes, because PHP cannot read a pipe on Windows
        // without waiting for it.
        $files = ["{$folder}/input", "{$folder}/output", "{$folder}/errors"];
        $process = null;

        try {
            File::makeDirectory("{$folder}/work", 0700, true);
            File::put($files[0], $input);

            $pipes = [];
            $process = proc_open(
                $command,
                [['file', $files[0], 'r'], ['file', $files[1], 'w'], ['file', $files[2], 'w']],
                $pipes,
                $folder.DIRECTORY_SEPARATOR.'work',
                $this->environment(),
                ['bypass_shell' => true],
            );

            if ($process === false) {
                throw new RuntimeException('The program could not be started.');
            }

            $end = hrtime(true) + $timeLimit * 1_000_000_000;

            while (($status = proc_get_status($process))['running'] && hrtime(true) < $end) {
                usleep(50_000);
            }

            if ($status['running']) {
                $this->stop($process);
            }

            return new ToolResult($status['exitcode'], File::get($files[1]), File::get($files[2]), $status['running']);
        } finally {
            if (is_resource($process)) {
                $this->stop($process);
                proc_close($process);
            }

            File::deleteDirectory($folder);
        }
    }

    /**
     * @return array<string, string>
     */
    private function environment(): array
    {
        return array_filter(
            getenv(),
            fn (string $name): bool => in_array(strtoupper($name), self::ENVIRONMENT, true),
            ARRAY_FILTER_USE_KEY,
        );
    }

    /**
     * Stop the program and its children, and wait until it is gone.
     *
     * @param  resource  $process
     */
    private function stop($process): void
    {
        $status = proc_get_status($process);

        if (! $status['running']) {
            return;
        }

        PHP_OS_FAMILY === 'Windows'
            ? $this->quietly([getenv('SystemRoot').'\System32\taskkill.exe', '/F', '/T', '/PID', (string) $status['pid']])
            : $this->quietly(['kill', '-9', ...array_map(strval(...), $this->withDescendants($status['pid']))]);

        for ($i = 0; $i < 100 && proc_get_status($process)['running']; $i++) {
            usleep(50_000);
        }
    }

    /**
     * @return list<int>
     */
    private function withDescendants(int $pid): array
    {
        $children = [];

        foreach (explode("\n", $this->quietly(['ps', '-A', '-o', 'pid=,ppid='])) as $line) {
            if (preg_match('/^\s*(\d+)\s+(\d+)\s*$/', $line, $numbers) === 1) {
                $children[(int) $numbers[2]][] = (int) $numbers[1];
            }
        }

        $found = [$pid];

        for ($i = 0; $i < count($found); $i++) {
            array_push($found, ...($children[$found[$i]] ?? []));
        }

        return $found;
    }

    /**
     * @param  non-empty-list<string>  $command
     */
    private function quietly(array $command): string
    {
        $process = proc_open($command, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);

        if ($process === false) {
            return '';
        }

        $output = (string) stream_get_contents($pipes[1]);
        proc_close($process);

        return $output;
    }
}
