<?php

namespace App\Products\Fetch;

use App\Products\ReadFailure;
use GuzzleHttp\Psr7\Exception\MalformedUriException;
use GuzzleHttp\Psr7\Uri;
use GuzzleHttp\Psr7\UriResolver;

/**
 * An `http` or `https` address in one unambiguous spelling. The request is made
 * from these parts, never from the text the user typed, so what is checked is
 * what is fetched.
 */
final readonly class WebAddress
{
    public const int MAX_LENGTH = 2048;

    private const array PORTS = ['http' => 80, 'https' => 443];

    private function __construct(
        public string $scheme,
        /** A lower case host name, or an IP address without brackets. */
        public string $host,
        /** The path and the query. */
        private string $target,
    ) {}

    /**
     * @throws FetchFailed
     */
    public static function parse(string $text): self
    {
        $text = trim($text);

        if ($text === '' || strlen($text) > self::MAX_LENGTH || preg_match('/[\x00-\x1f\x7f\\\\]/', $text) === 1) {
            throw new FetchFailed(ReadFailure::InvalidAddress);
        }

        // People paste addresses without the scheme.
        if (preg_match('~^[a-z][a-z0-9+.-]*:~i', $text) !== 1) {
            $text = 'https://'.ltrim($text, '/');
        }

        $parts = preg_match('~^https?://[^/?#]~i', $text) === 1 ? parse_url($text) : false;

        if ($parts === false || ! isset($parts['scheme'], $parts['host'])) {
            throw new FetchFailed(ReadFailure::InvalidAddress);
        }

        $scheme = strtolower($parts['scheme']);

        // Shops use the usual port. Any other is more likely a service that is
        // not meant for visitors.
        if (isset($parts['user']) || isset($parts['pass']) || ($parts['port'] ?? self::PORTS[$scheme]) !== self::PORTS[$scheme]) {
            throw new FetchFailed(ReadFailure::UnsafeAddress);
        }

        return new self(
            $scheme,
            self::host($parts['host']),
            self::encode(($parts['path'] ?? '/').(isset($parts['query']) ? "?{$parts['query']}" : '')),
        );
    }

    /**
     * The address a link or a redirect on this page leads to.
     *
     * @throws FetchFailed
     */
    public function follow(string $link): self
    {
        try {
            $target = UriResolver::resolve(new Uri($this->url()), new Uri(self::encode(trim($link))));
        } catch (MalformedUriException) {
            throw new FetchFailed(ReadFailure::InvalidAddress);
        }

        return self::parse((string) $target);
    }

    public function url(): string
    {
        $host = str_contains($this->host, ':') ? "[{$this->host}]" : $this->host;

        return "{$this->scheme}://{$host}{$this->target}";
    }

    public function port(): int
    {
        return self::PORTS[$this->scheme];
    }

    public function isIp(): bool
    {
        return filter_var($this->host, FILTER_VALIDATE_IP) !== false;
    }

    /**
     * @throws FetchFailed
     */
    private static function host(string $host): string
    {
        if (str_starts_with($host, '[')) {
            $ip = substr($host, 1, -1);

            return filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) !== false
                ? strtolower($ip)
                : throw new FetchFailed(ReadFailure::UnsafeAddress);
        }

        // Turns other scripts into ASCII, also digits and dots of other scripts.
        if (preg_match('/[^\x00-\x7f]/', $host) === 1) {
            $host = idn_to_ascii($host, IDNA_DEFAULT, INTL_IDNA_VARIANT_UTS46) ?: '';
        }

        $host = strtolower(preg_replace('/\.$/', '', $host) ?? '');
        $label = '[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?';

        if (strlen($host) > 253 || preg_match("/^{$label}(?:\\.{$label})*$/D", $host) !== 1) {
            throw new FetchFailed(ReadFailure::InvalidAddress);
        }

        // `127.1`, `2130706433`, `0x7f.0.0.1` and `0177.0.0.1` are all 127.0.0.1
        // to some programs. Only the usual spelling of an address is accepted.
        if (preg_match('/(?:^|\.)(?:\d+|0x[0-9a-f]*)$/D', $host) === 1
            && filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) === false) {
            throw new FetchFailed(ReadFailure::UnsafeAddress);
        }

        return $host;
    }

    /** Percent-encode what may not be in an address, and leave the rest. */
    private static function encode(string $text): string
    {
        return preg_replace_callback('/[^\x21-\x7e]|["<>`{}|^]/', fn (array $match): string => rawurlencode($match[0]), $text) ?? '';
    }
}
