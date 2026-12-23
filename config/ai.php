<?php

return [

    /*
    |--------------------------------------------------------------------------
    | AI connection
    |--------------------------------------------------------------------------
    |
    | "off" sends nothing. "claude" runs the Claude Code command-line tool that
    | is signed in on this computer. "fake" returns recorded answers. See "Use
    | the AI connection" in README.md.
    |
    */

    'provider' => env('AI_PROVIDER', 'off'),

    /** A call that takes longer than this many seconds is stopped. */
    'time_limit' => (int) env('AI_TIME_LIMIT', 180),

    /** A call that no queue worker has started after this many seconds is given up. */
    'start_limit' => (int) env('AI_START_LIMIT', 120),

    'claude' => [
        /** A name on the PATH or the full path of the program. */
        'command' => env('AI_CLAUDE_COMMAND', 'claude'),
        'model' => 'opus',
        'effort' => 'low',
    ],

    'fake' => [
        /** One file for each purpose, `<purpose>.json`. */
        'answers' => base_path('tests/fixtures/ai'),
        'seconds' => (int) env('AI_FAKE_SECONDS', 0),
    ],

];
