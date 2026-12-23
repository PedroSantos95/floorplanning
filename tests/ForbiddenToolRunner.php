<?php

namespace Tests;

use App\Ai\ToolResult;
use App\Ai\ToolRunner;
use LogicException;

/**
 * Stands in for the real runner in every test and remembers who tried.
 */
final class ForbiddenToolRunner implements ToolRunner
{
    /** @var list<string> */
    public array $tried = [];

    public function run(array $command, string $input, int $timeLimit): ToolResult
    {
        $this->tried[] = $command[0];

        throw new LogicException("A test tried to start [{$command[0]}].");
    }
}
