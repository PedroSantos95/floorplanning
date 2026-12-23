<?php

namespace App\Products\Fetch;

use App\Products\ReadFailure;

class CurlTransport implements Transport
{
    /** Says what it is, and nothing about the user or this app. */
    private const string USER_AGENT = 'Mozilla/5.0 (compatible; ProductPageReader/1.0)';

    private const int MAX_HEADER_BYTES = 65536;

    public function get(WebAddress $address, array $ips, string $accept, int $maxBytes, float $seconds): Response
    {
        $headers = [];
        $headerBytes = 0;
        $body = '';
        $isTooLarge = false;

        $curl = curl_init();
        curl_setopt_array($curl, $this->options($address, $ips, $accept, $seconds) + [
            CURLOPT_HEADERFUNCTION => function ($curl, string $line) use (&$headers, &$headerBytes, &$isTooLarge): int {
                $headerBytes += strlen($line);

                if ($headerBytes > self::MAX_HEADER_BYTES) {
                    $isTooLarge = true;

                    return 0;
                }

                if (str_contains($line, ':')) {
                    [$name, $value] = explode(':', $line, 2);
                    $headers[strtolower(trim($name))] = trim($value);
                }

                return strlen($line);
            },
            CURLOPT_WRITEFUNCTION => function ($curl, string $chunk) use (&$body, &$isTooLarge, $maxBytes): int {
                if (strlen($body) + strlen($chunk) > $maxBytes) {
                    $isTooLarge = true;

                    return 0;
                }

                $body .= $chunk;

                return strlen($chunk);
            },
        ]);

        $isDone = curl_exec($curl);

        if ($isDone === false) {
            throw new FetchFailed(match (true) {
                $isTooLarge => ReadFailure::TooLarge,
                curl_errno($curl) === CURLE_OPERATION_TIMEDOUT => ReadFailure::Timeout,
                default => ReadFailure::Unavailable,
            });
        }

        return new Response(curl_getinfo($curl, CURLINFO_RESPONSE_CODE), $headers, $body);
    }

    /**
     * @param  list<string>  $ips
     * @return array<int, mixed>
     */
    protected function options(WebAddress $address, array $ips, string $accept, float $seconds): array
    {
        return [
            CURLOPT_URL => $address->url(),
            CURLOPT_PROTOCOLS_STR => 'http,https',
            CURLOPT_FOLLOWLOCATION => false,
            // Connect to the addresses that were checked and look nothing up.
            CURLOPT_RESOLVE => $address->isIp() ? [] : [$this->pin($address, $ips)],
            // A proxy from the environment would do its own lookup.
            CURLOPT_PROXY => '',
            CURLOPT_NOPROXY => '*',
            CURLOPT_CONNECTTIMEOUT_MS => (int) max(1, min(5, $seconds) * 1000),
            CURLOPT_TIMEOUT_MS => (int) max(1, $seconds * 1000),
            CURLOPT_USERAGENT => self::USER_AGENT,
            CURLOPT_HTTPHEADER => ["Accept: {$accept}", 'Accept-Language: en;q=0.9,*;q=0.5'],
            // All that curl can unpack. The limit counts the unpacked bytes.
            CURLOPT_ENCODING => '',
        ];
    }

    /**
     * @param  list<string>  $ips
     */
    private function pin(WebAddress $address, array $ips): string
    {
        $ips = array_map(fn (string $ip): string => str_contains($ip, ':') ? "[{$ip}]" : $ip, $ips);

        return "{$address->host}:{$address->port()}:".implode(',', $ips);
    }
}
