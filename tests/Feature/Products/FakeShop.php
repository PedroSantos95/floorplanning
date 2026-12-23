<?php

namespace Tests\Feature\Products;

use App\Products\Fetch\HostResolver;
use App\Products\Fetch\Response;
use App\Products\Fetch\Transport;
use App\Products\Fetch\WebAddress;
use PHPUnit\Framework\Assert;

/**
 * An internet with one synthetic shop. It takes the place of the resolver and
 * the transport, and SafeFetcher with all its checks stays in between.
 */
class FakeShop implements HostResolver, Transport
{
    public const string PUBLIC_IP = '93.184.215.14';

    /** @var array<string, list<string>> */
    public array $hosts = [
        'shop.example' => [self::PUBLIC_IP],
        'images.shop.example' => [self::PUBLIC_IP],
    ];

    /** @var list<string> the addresses that were connected to */
    public array $requests = [];

    /** @var list<string> the host names that were looked up */
    public array $lookups = [];

    /** A file that gets a line for every request. */
    public string|false $log = false;

    /** @var array<string, Response> */
    private array $responses = [];

    public function page(string $url, string $fixture): void
    {
        $this->html($url, (string) file_get_contents(__DIR__."/../../fixtures/products/{$fixture}.html"));
    }

    public function html(string $url, string $html, string $type = 'text/html; charset=utf-8'): void
    {
        $this->responses[$url] = new Response(200, ['content-type' => $type], $html);
    }

    public function redirect(string $url, string $to, int $status = 302): void
    {
        $this->responses[$url] = new Response($status, ['location' => $to]);
    }

    public function status(string $url, int $status): void
    {
        $this->responses[$url] = new Response($status, ['content-type' => 'text/html'], '<h1>No</h1>');
    }

    /** The photo that all fixtures show. */
    public function photo(?string $bytes = null): void
    {
        foreach (['shop.example', 'images.shop.example'] as $host) {
            $this->responses["https://{$host}/pictures/sofa.png"] = new Response(200, ['content-type' => 'image/png'], $bytes ?? self::picture());
        }
    }

    public static function picture(int $width = 1200, int $height = 900): string
    {
        $picture = imagecreatetruecolor($width, $height);
        imagefill($picture, 0, 0, (int) imagecolorallocate($picture, 245, 245, 245));
        $blue = (int) imagecolorallocate($picture, 40, 90, 160);
        imagefilledrectangle($picture, (int) ($width * .1), (int) ($height * .3), (int) ($width * .9), (int) ($height * .8), $blue);
        ob_start();
        imagepng($picture);

        return (string) ob_get_clean();
    }

    public function resolve(string $host): array
    {
        $this->lookups[] = $host;

        return $this->hosts[$host] ?? [];
    }

    public function get(WebAddress $address, array $ips, string $accept, int $maxBytes, float $seconds): Response
    {
        // Nothing may be connected to that was not looked up and checked.
        Assert::assertSame($address->isIp() ? [$address->host] : $this->hosts[$address->host], $ips);
        $this->requests[] = $address->url();

        if ($this->log !== false) {
            file_put_contents($this->log, $address->url()."\n", FILE_APPEND);
        }

        return $this->responses[$address->url()] ?? new Response(404, []);
    }
}
