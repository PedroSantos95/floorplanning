<?php

namespace App\Products\Fetch;

class SystemResolver implements HostResolver
{
    public function resolve(string $host): array
    {
        // A name that does not exist gives a warning, not only an empty answer.
        $ipv4 = @gethostbynamel($host) ?: [];
        $ipv6 = array_column(@dns_get_record($host, DNS_AAAA) ?: [], 'ipv6');

        return array_values(array_unique([...$ipv4, ...$ipv6]));
    }
}
