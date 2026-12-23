<?php

namespace App\Products\Fetch;

use Symfony\Component\HttpFoundation\IpUtils;

/**
 * Tells addresses on the public internet from all others.
 */
final class PublicAddress
{
    /** The special ranges of the IANA registry, and one address of a cloud. */
    private const array REFUSED_IPV4 = [
        '0.0.0.0/8',
        '10.0.0.0/8',
        '100.64.0.0/10',
        '127.0.0.0/8',
        '168.63.129.16/32', // the metadata of Azure
        '169.254.0.0/16', // link-local, with the metadata of most clouds
        '172.16.0.0/12',
        '192.0.0.0/24',
        '192.0.2.0/24',
        '192.88.99.0/24',
        '192.168.0.0/16',
        '198.18.0.0/15',
        '198.51.100.0/24',
        '203.0.113.0/24',
        '224.0.0.0/4',
        '240.0.0.0/4',
    ];

    /**
     * Public IPv6 is one block. Everything outside it is refused: loopback,
     * private, link-local, and IPv4 written as IPv6.
     */
    private const string PUBLIC_IPV6 = '2000::/3';

    private const array REFUSED_IPV6 = [
        '2001::/23', // also Teredo, which holds an IPv4 address
        '2001:db8::/32',
        '2002::/16', // 6to4, which holds an IPv4 address
        '3fff::/20',
    ];

    public static function isPublic(string $ip): bool
    {
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false) {
            return ! IpUtils::checkIp($ip, self::REFUSED_IPV4);
        }

        return filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) !== false
            && IpUtils::checkIp($ip, self::PUBLIC_IPV6)
            && ! IpUtils::checkIp($ip, self::REFUSED_IPV6);
    }
}
