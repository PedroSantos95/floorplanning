<?php

namespace App\Ai;

/**
 * Runs a program on this computer and waits for it.
 */
interface ToolRunner
{
    /**
     * @param  non-empty-list<string>  $command  the full path of the program and its arguments, never a shell line
     * @param  string  $input  what the program reads from standard input
     */
    public function run(array $command, string $input, int $timeLimit): ToolResult;
}
