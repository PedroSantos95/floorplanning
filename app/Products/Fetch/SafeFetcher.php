<?php

namespace App\Products\Fetch;

use App\Products\ReadFailure;

/**
 * Fetches an address that a user typed or a web page named. The server can
 * reach places the user cannot, so every address on the way has to be on the
 * public internet.
 *
 * The host name is resolved once, all its addresses are checked, and the
 * connection is made to one of those. The name cannot give another answer
 * between the check and the request. Every redirect goes through the same.
 */
class SafeFetcher
{
    private const int MAX_REDIRECTS = 3;

    private const int PAGE_BYTES = 4 * 1024 * 1024;

    private const int PHOTO_BYTES = 10 * 1024 * 1024;

    private const float SECONDS = 10;

    public function __construct(
        private readonly HostResolver $resolver,
        private readonly Transport $transport,
    ) {}

    /**
     * @throws FetchFailed
     */
    public function page(WebAddress $address): Page
    {
        [$address, $response] = $this->get($address, 'text/html,application/xhtml+xml;q=0.9', self::PAGE_BYTES);
        $type = $response->headers['content-type'] ?? '';

        if (preg_match('~^\s*(?:text/html|application/xhtml\+xml)\s*(?:;|$)~i', $type) !== 1) {
            throw new FetchFailed(ReadFailure::WrongType);
        }

        preg_match('/charset\s*=\s*["\']?([\w.:-]+)/i', $type, $charset);

        return new Page($address->url(), $response->body, $charset[1] ?? null);
    }

    /**
     * The bytes of a picture. ProductPhoto finds out whether they are one.
     *
     * @throws FetchFailed
     */
    public function photo(WebAddress $address): string
    {
        [, $response] = $this->get($address, 'image/webp,image/avif,image/png,image/jpeg,image/*;q=0.8', self::PHOTO_BYTES);

        return $response->body;
    }

    /**
     * @return array{WebAddress, Response}
     *
     * @throws FetchFailed
     */
    private function get(WebAddress $address, string $accept, int $maxBytes): array
    {
        $deadline = microtime(true) + self::SECONDS;

        for ($redirects = 0; ; $redirects++) {
            $ips = $this->publicAddressesOf($address);
            $left = $deadline - microtime(true);

            if ($left <= 0) {
                throw new FetchFailed(ReadFailure::Timeout);
            }

            $response = $this->transport->get($address, $ips, $accept, $maxBytes, $left);
            $location = $response->headers['location'] ?? '';

            if (! in_array($response->status, [301, 302, 303, 307, 308], true) || $location === '') {
                break;
            }

            if ($redirects === self::MAX_REDIRECTS) {
                throw new FetchFailed(ReadFailure::TooManyRedirects);
            }

            $address = $address->follow($location);
        }

        return match (true) {
            $response->status === 200 => [$address, $response],
            in_array($response->status, [404, 410], true) => throw new FetchFailed(ReadFailure::NotFound),
            in_array($response->status, [401, 402, 403, 405, 406, 429, 451, 503], true) => throw new FetchFailed(ReadFailure::Refused),
            default => throw new FetchFailed(ReadFailure::Unavailable),
        };
    }

    /**
     * @return non-empty-list<string>
     *
     * @throws FetchFailed
     */
    private function publicAddressesOf(WebAddress $address): array
    {
        $ips = $address->isIp() ? [$address->host] : $this->resolver->resolve($address->host);

        if ($ips === []) {
            throw new FetchFailed(ReadFailure::UnknownHost);
        }

        // One bad address is enough. A public site has no private ones.
        foreach ($ips as $ip) {
            if (! PublicAddress::isPublic($ip)) {
                throw new FetchFailed(ReadFailure::UnsafeAddress);
            }
        }

        return $ips;
    }
}
