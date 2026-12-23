<?php

namespace Tests\Feature\Products;

use App\Products\Fetch\FetchFailed;
use App\Products\Fetch\PublicAddress;
use App\Products\Fetch\SafeFetcher;
use App\Products\Fetch\WebAddress;
use App\Products\ReadFailure;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class SafeFetcherTest extends TestCase
{
    private FakeShop $shop;

    protected function setUp(): void
    {
        parent::setUp();
        $this->shop = new FakeShop;
    }

    #[DataProvider('refusedAddresses')]
    public function test_an_address_that_is_not_public_is_refused_without_a_request(string $url, ReadFailure $reason = ReadFailure::UnsafeAddress): void
    {
        $this->shop->hosts['localhost'] = ['127.0.0.1', '::1'];

        $this->assertFails($reason, $url);
        $this->assertSame([], $this->shop->requests);
    }

    /**
     * @return array<string, array{0: string, 1?: ReadFailure}>
     */
    public static function refusedAddresses(): array
    {
        return [
            'localhost' => ['http://localhost'],
            'localhost with a dot' => ['http://localhost./'],
            'loopback' => ['http://127.0.0.1'],
            'other loopback' => ['http://127.8.9.10/x'],
            'metadata' => ['http://169.254.169.254/latest/meta-data/'],
            'metadata of Azure' => ['http://168.63.129.16/'],
            'private 10' => ['http://10.0.0.1'],
            'private 172' => ['http://172.31.255.255'],
            'private 192' => ['http://192.168.1.1'],
            'shared' => ['http://100.100.100.200'],
            'zero' => ['http://0.0.0.0'],
            'broadcast' => ['http://255.255.255.255'],
            'multicast' => ['http://224.0.0.1'],
            'one number' => ['http://2130706433'],
            'hexadecimal' => ['http://0x7f000001'],
            'hexadecimal parts' => ['http://0x7f.0x0.0x0.0x1'],
            'octal' => ['http://0177.0.0.1'],
            'short' => ['http://127.1'],
            'number with a dot' => ['http://2130706433./'],
            'digits of another script' => ["http://\u{FF11}\u{FF12}\u{FF17}\u{3002}0\u{3002}0\u{3002}1"],
            'IPv6 loopback' => ['http://[::1]'],
            'IPv6 loopback written out' => ['http://[0:0:0:0:0:0:0:1]/'],
            'IPv6 unspecified' => ['http://[::]'],
            'IPv4 as IPv6' => ['http://[::ffff:127.0.0.1]'],
            'IPv4 as IPv6 in hexadecimal' => ['http://[::ffff:7f00:1]'],
            'public IPv4 as IPv6' => ['http://[::ffff:93.184.215.14]'],
            'IPv4 translated' => ['http://[64:ff9b::a9fe:a9fe]'],
            '6to4' => ['http://[2002:7f00:1::]'],
            'Teredo' => ['http://[2001:0:7f00:1::]'],
            'IPv6 private' => ['http://[fd00:ec2::254]'],
            'IPv6 link-local' => ['http://[fe80::1]'],
            'IPv6 with a zone' => ['http://[fe80::1%25eth0]'],
            'another port' => ['http://shop.example:8080/'],
            'a user name' => ['http://user@shop.example/'],
            'a user name that looks like the host' => ['http://shop.example:80@127.0.0.1/'],
            'file' => ['file:///etc/passwd', ReadFailure::InvalidAddress],
            'ftp' => ['ftp://shop.example/', ReadFailure::InvalidAddress],
            'gopher' => ['gopher://127.0.0.1:6379/_x', ReadFailure::InvalidAddress],
            'data' => ['data:text/html,hello', ReadFailure::InvalidAddress],
            'script' => ['javascript:alert(1)', ReadFailure::InvalidAddress],
            'backslash' => ['http://shop.example\\@127.0.0.1/', ReadFailure::InvalidAddress],
            'line break' => ["http://shop.example/\r\nHost: localhost", ReadFailure::InvalidAddress],
            'encoded host' => ['http://127.0.0.1%2f.shop.example/', ReadFailure::InvalidAddress],
            'no host' => ['http:///sofa', ReadFailure::InvalidAddress],
            'words' => ['a blue sofa', ReadFailure::InvalidAddress],
            'empty' => ['  ', ReadFailure::InvalidAddress],
            'too long' => ['https://shop.example/'.str_repeat('a', 2048), ReadFailure::InvalidAddress],
            'unknown host' => ['https://nowhere.example/', ReadFailure::UnknownHost],
        ];
    }

    /**
     * @param  list<string>  $ips
     */
    #[DataProvider('refusedAnswers')]
    public function test_a_host_name_with_an_address_that_is_not_public_is_refused(array $ips): void
    {
        $this->shop->hosts['inside.example'] = $ips;

        $this->assertFails(ReadFailure::UnsafeAddress, 'https://inside.example/sofa');
        $this->assertSame([], $this->shop->requests);
    }

    /**
     * @return array<string, array{list<string>}>
     */
    public static function refusedAnswers(): array
    {
        return [
            'private' => [['10.1.2.3']],
            'metadata' => [['169.254.169.254']],
            'one of several' => [[FakeShop::PUBLIC_IP, '192.168.0.10']],
            'only the IPv6 address' => [[FakeShop::PUBLIC_IP, '::1']],
            'IPv4 as IPv6' => [['::ffff:10.0.0.1']],
        ];
    }

    #[DataProvider('refusedTargets')]
    public function test_a_redirect_to_an_address_that_is_not_public_is_refused(string $target, ReadFailure $reason = ReadFailure::UnsafeAddress): void
    {
        $this->shop->hosts['inside.example'] = ['10.1.2.3'];
        $this->shop->redirect('https://shop.example/sofa', '/moved');
        $this->shop->redirect('https://shop.example/moved', $target);

        $this->assertFails($reason, 'https://shop.example/sofa');
        $this->assertSame(['https://shop.example/sofa', 'https://shop.example/moved'], $this->shop->requests);
    }

    /**
     * @return array<string, array{0: string, 1?: ReadFailure}>
     */
    public static function refusedTargets(): array
    {
        return [
            'loopback' => ['http://127.0.0.1/admin'],
            'metadata' => ['http://169.254.169.254/latest'],
            'without a scheme' => ['//127.0.0.1/admin'],
            'a host name inside' => ['https://inside.example/'],
            'an unusual spelling' => ['http://0x7f.1/'],
            'another port' => ['https://shop.example:6379/'],
            'a file' => ['file:///etc/passwd', ReadFailure::InvalidAddress],
        ];
    }

    public function test_every_redirect_is_looked_up_again(): void
    {
        // The name answers with a public address first and a private one later.
        $shop = new class extends FakeShop
        {
            public function resolve(string $host): array
            {
                $this->hosts[$host] = $this->lookups === [] ? [self::PUBLIC_IP] : ['127.0.0.1'];

                return parent::resolve($host);
            }
        };
        $shop->redirect('https://shop.example/sofa', '/moved');
        $this->shop = $shop;

        $this->assertFails(ReadFailure::UnsafeAddress, 'https://shop.example/sofa');
        $this->assertSame(['https://shop.example/sofa'], $shop->requests);
    }

    public function test_three_redirects_are_followed_and_a_fourth_is_not(): void
    {
        foreach ([1, 2, 3] as $step) {
            $this->shop->redirect("https://shop.example/{$step}", '/'.($step + 1));
        }
        $this->shop->html('https://shop.example/4', '<p>Here</p>');
        $this->shop->redirect('https://shop.example/0', '1');

        $page = $this->fetcher()->page(WebAddress::parse('https://shop.example/1'));

        $this->assertSame('https://shop.example/4', $page->url);
        $this->assertSame('<p>Here</p>', $page->body);
        $this->assertFails(ReadFailure::TooManyRedirects, 'https://shop.example/0');
    }

    public function test_only_html_is_read(): void
    {
        foreach (['application/pdf', 'application/json', 'image/png', 'text/plain', 'text/html-x', ''] as $type) {
            $this->shop->html('https://shop.example/file', 'x', $type);
            $this->assertFails(ReadFailure::WrongType, 'https://shop.example/file');
        }
    }

    public function test_each_answer_of_a_shop_has_its_reason(): void
    {
        $reasons = [
            401 => ReadFailure::Refused, 403 => ReadFailure::Refused, 429 => ReadFailure::Refused, 503 => ReadFailure::Refused,
            404 => ReadFailure::NotFound, 410 => ReadFailure::NotFound,
            204 => ReadFailure::Unavailable, 302 => ReadFailure::Unavailable, 500 => ReadFailure::Unavailable,
        ];

        foreach ($reasons as $status => $reason) {
            $this->shop->status('https://shop.example/sofa', $status);
            $this->assertFails($reason, 'https://shop.example/sofa');
        }
    }

    public function test_an_address_has_one_spelling(): void
    {
        $spellings = [
            'shop.example/a?b=1' => 'https://shop.example/a?b=1',
            ' HTTPS://Shop.Example:443/a?b=1#photos ' => 'https://shop.example/a?b=1',
            'http://shop.example.' => 'http://shop.example/',
            'https://shop.example/sofá bed?c=ü' => 'https://shop.example/sof%C3%A1%20bed?c=%C3%BC',
            'https://shop.example/100%25/x' => 'https://shop.example/100%25/x',
            'https://möbel.example/' => 'https://xn--mbel-5qa.example/',
            'http://93.184.215.14/x' => 'http://93.184.215.14/x',
            'http://[2606:2800:21F:CB07::1]/x' => 'http://[2606:2800:21f:cb07::1]/x',
        ];

        foreach ($spellings as $text => $url) {
            $this->assertSame($url, WebAddress::parse($text)->url());
        }
    }

    public function test_public_addresses_are_public(): void
    {
        foreach (['93.184.215.14', '8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:2800:21f:cb07::1', '2001:4860:4860::8888'] as $ip) {
            $this->assertTrue(PublicAddress::isPublic($ip), $ip);
        }

        foreach (['', 'shop.example', '127.1', '2001:db8::1', 'ff02::1'] as $ip) {
            $this->assertFalse(PublicAddress::isPublic($ip), $ip);
        }
    }

    private function fetcher(): SafeFetcher
    {
        return new SafeFetcher($this->shop, $this->shop);
    }

    private function assertFails(ReadFailure $reason, string $url): void
    {
        try {
            $this->fetcher()->page(WebAddress::parse($url));
        } catch (FetchFailed $failure) {
            $this->assertSame($reason, $failure->reason, $url);

            return;
        }

        $this->fail("[{$url}] was fetched.");
    }
}
