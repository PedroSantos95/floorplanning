<?php

namespace Tests\Feature\Products;

use App\Products\Fetch\CurlTransport;
use App\Products\Fetch\FetchFailed;
use App\Products\Fetch\Response;
use App\Products\Fetch\WebAddress;
use App\Products\ReadFailure;
use Symfony\Component\Process\PhpExecutableFinder;
use Symfony\Component\Process\Process;
use Tests\TestCase;

/**
 * Sends real requests to a small server on this computer. The transport has no
 * opinion about addresses, so it can. SafeFetcher never lets it.
 */
class CurlTransportTest extends TestCase
{
    private static Process $server;

    private static int $port;

    public static function setUpBeforeClass(): void
    {
        parent::setUpBeforeClass();

        $socket = stream_socket_server('tcp://127.0.0.1:0');
        self::assertNotFalse($socket);
        self::$port = (int) substr((string) strrchr((string) stream_socket_get_name($socket, false), ':'), 1);
        fclose($socket);

        self::$server = new Process([(new PhpExecutableFinder)->find() ?: 'php', '-S', '127.0.0.1:'.self::$port, __DIR__.'/../../fixtures/products/server.php']);
        self::$server->start();

        for ($i = 0; $i < 100; $i++) {
            if (@fsockopen('127.0.0.1', self::$port) !== false) {
                return;
            }

            usleep(50_000);
        }

        self::fail('The test server did not start.');
    }

    public static function tearDownAfterClass(): void
    {
        self::$server->stop(0);
        parent::tearDownAfterClass();
    }

    public function test_it_connects_to_the_address_it_is_given_and_says_nothing_personal(): void
    {
        // The name does not exist, so an answer proves that it was not looked up.
        $response = $this->fetch('/echo');

        $this->assertSame(200, $response->status);
        $this->assertSame('text/html; charset=utf-8', $response->headers['content-type']);

        $request = json_decode($response->body, true);
        $this->assertSame('shop.invalid', $request['host']);
        $this->assertEqualsCanonicalizing(['Host', 'User-Agent', 'Accept', 'Accept-Language', 'Accept-Encoding'], $request['headers']);
        $this->assertSame('Mozilla/5.0 (compatible; ProductPageReader/1.0)', $request['agent']);
    }

    public function test_a_proxy_in_the_environment_is_not_used(): void
    {
        putenv('http_proxy=http://127.0.0.1:1');

        try {
            $this->assertSame(200, $this->fetch('/echo')->status);
        } finally {
            putenv('http_proxy');
        }
    }

    public function test_it_does_not_follow_a_redirect(): void
    {
        $response = $this->fetch('/redirect');

        $this->assertSame(302, $response->status);
        $this->assertSame('/echo', $response->headers['location']);
    }

    public function test_it_stops_at_the_limit_of_size(): void
    {
        $this->assertSame(5000, strlen($this->fetch('/large?bytes=5000', maxBytes: 5000)->body));
        $this->assertFails(ReadFailure::TooLarge, '/large?bytes=5001', maxBytes: 5000);
    }

    public function test_the_limit_counts_unpacked_bytes(): void
    {
        $this->assertFails(ReadFailure::TooLarge, '/packed', maxBytes: 100_000);
    }

    public function test_it_stops_at_the_limit_of_time(): void
    {
        $start = microtime(true);

        $this->assertFails(ReadFailure::Timeout, '/slow', seconds: 0.5);
        $this->assertLessThan(2, microtime(true) - $start);
    }

    public function test_no_connection_is_a_failure(): void
    {
        $this->expectExceptionObject(new FetchFailed(ReadFailure::Unavailable));

        // Nothing listens on port 1.
        $this->transport(1)->get(WebAddress::parse('http://shop.invalid/'), ['127.0.0.1'], 'text/html', 1000, 3);
    }

    private function fetch(string $path, int $maxBytes = 100_000, float $seconds = 5): Response
    {
        return $this->transport(self::$port)->get(WebAddress::parse("http://shop.invalid{$path}"), ['127.0.0.1'], 'text/html', $maxBytes, $seconds);
    }

    private function assertFails(ReadFailure $reason, string $path, int $maxBytes = 100_000, float $seconds = 5): void
    {
        try {
            $this->fetch($path, $maxBytes, $seconds);
        } catch (FetchFailed $failure) {
            $this->assertSame($reason, $failure->reason);

            return;
        }

        $this->fail("[{$path}] was fetched.");
    }

    /** The real transport, on the port of the test server instead of 80. */
    private function transport(int $port): CurlTransport
    {
        return new class($port) extends CurlTransport
        {
            public function __construct(private readonly int $port) {}

            protected function options(WebAddress $address, array $ips, string $accept, float $seconds): array
            {
                $options = parent::options($address, $ips, $accept, $seconds);
                $options[CURLOPT_RESOLVE] = str_replace(':80:', ":{$this->port}:", $options[CURLOPT_RESOLVE]);

                return [CURLOPT_CONNECT_TO => ["{$address->host}:80:{$address->host}:{$this->port}"]] + $options;
            }
        };
    }
}
