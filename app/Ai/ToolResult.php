<?php

namespace App\Ai;

final readonly class ToolResult
{
    public function __construct(
        public int $exitCode,
        public string $output,
        public string $errors,
        public bool $stopped,
    ) {}
}
