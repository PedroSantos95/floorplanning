<?php

namespace App\Products\Fetch;

/**
 * Sends one GET request. It decides nothing: SafeFetcher has checked the
 * addresses before and looks at the answer after.
 */
interface Transport
{
    /**
     * @param  list<string>  $ips  the only addresses it may connect to
     * @param  string  $accept  the `Accept` header
     * @param  int  $maxBytes  the most to read, after unpacking
     * @param  float  $seconds  the most time to take
     *
     * @throws FetchFailed
     */
    public function get(WebAddress $address, array $ips, string $accept, int $maxBytes, float $seconds): Response;
}
