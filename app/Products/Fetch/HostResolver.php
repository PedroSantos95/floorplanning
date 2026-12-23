<?php

namespace App\Products\Fetch;

interface HostResolver
{
    /**
     * Every IPv4 and IPv6 address of a host name. Empty when it has none.
     *
     * @return list<string>
     */
    public function resolve(string $host): array;
}
