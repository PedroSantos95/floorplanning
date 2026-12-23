<?php

namespace Tests\Feature\Products;

use App\Products\Money;
use App\Products\Reading\HtmlPage;
use App\Products\Reading\PageReader;
use App\Products\Reading\Reading;
use App\Products\Reading\SizeText;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class PageReaderTest extends TestCase
{
    private const string URL = 'https://shop.example/sofa';

    public function test_the_structured_data_comes_first(): void
    {
        $reading = $this->fixture('structured');

        $this->assertSame([
            'name' => 'Harbour 3-seat sofa & cushions', 'price' => [129990, 'EUR'], 'colour' => 'Ocean blue',
            'category' => 'Furniture > Sofas', 'photo' => '/pictures/sofa.png', 'width' => 2150, 'depth' => 925, 'height' => 830,
        ], $reading->values);
        $this->assertSame(['structured'], array_values(array_unique($reading->sources)));
        $this->assertNull($reading->assign);
        $this->assertSame([], $reading->notes);
    }

    public function test_the_tags_for_sharing_come_next(): void
    {
        $reading = $this->fixture('tags');

        $this->assertEqualsCanonicalizing([
            'name' => 'Fjord armchair', 'price' => [34900, 'EUR'], 'colour' => 'Green',
            'photo' => 'https://images.shop.example/pictures/sofa.png', 'width' => 780, 'depth' => 820, 'height' => 1010,
        ], $reading->values);
        $this->assertSame('tags', $reading->sources['price']);
        $this->assertSame('text', $reading->sources['width']);
    }

    public function test_a_size_without_labels_is_left_for_the_user_to_assign(): void
    {
        $reading = $this->fixture('text');

        $this->assertSame(['axes' => ['width', 'depth', 'height'], 'sizes' => [2000, 900, 800]], $reading->assign);
        $this->assertArrayNotHasKey('width', $reading->values);
        $this->assertArrayNotHasKey('price', $reading->values);
        $this->assertSame([], $reading->notes);
    }

    public function test_a_size_that_is_not_there_is_not_made_up(): void
    {
        $reading = $this->fixture('no-size');

        $this->assertSame(['name', 'price', 'photo'], array_keys($reading->values));
        $this->assertSame([8900, 'EUR'], $reading->values['price']);
        $this->assertNull($reading->assign);
        $this->assertStringContainsString('dinner plate of forty centimetres', $reading->excerpt);
    }

    public function test_a_page_that_is_not_about_a_product_gives_nothing(): void
    {
        $this->assertNull($this->read((string) file_get_contents(base_path('tests/fixtures/products/robot-check.html'))));
        $this->assertNull($this->read(''));
        $this->assertNull($this->read('<title>Sofas</title><p>Welcome'));
    }

    /**
     * @param  array<string, int>|null  $sizes
     * @param  list<int>|null  $assign
     */
    #[DataProvider('sizes')]
    public function test_sizes_in_text(string $text, ?array $sizes, ?array $assign = null, bool $isUnitAssumed = false): void
    {
        $found = SizeText::find($text);

        $this->assertEquals($sizes, $found['sizes'] ?? null, $text);
        $this->assertSame($assign, $found['assign']['sizes'] ?? null, $text);
        $this->assertSame($isUnitAssumed, $found['isUnitAssumed'] ?? false, $text);
    }

    /**
     * @return array<string, array{0: string, 1: array<string, int>|null, 2?: list<int>|null, 3?: bool}>
     */
    public static function sizes(): array
    {
        $all = ['width' => 2000, 'depth' => 900, 'height' => 800];

        return [
            'three numbers' => ['200 × 90 × 80 cm', [], [2000, 900, 800]],
            'letter x' => ['Size: 200x90x80cm.', [], [2000, 900, 800]],
            'by' => ['200 by 90 by 80 cm', [], [2000, 900, 800]],
            'each with a unit' => ['200 cm x 90 cm x 80 cm', [], [2000, 900, 800]],
            'millimetres' => ['2.000 x 900 x 800 mm', [], [2000, 900, 800]],
            'metres' => ['2 x 0,9 x 0.8 m', [], [2000, 900, 800]],
            'inches' => ['80 x 35.5 x 30 in', [], [2032, 902, 762]],
            'no unit' => ['200 x 90 x 80', null],
            'four numbers' => ['200 x 90 x 80 x 70 cm', null],
            'two numbers' => ['200 x 90 cm', null],
            'letters' => ['W 200 D 90 H 80', $all, null, true],
            'letters in millimetres' => ['W2000 x D900 x H800', $all, null, true],
            'letters with a unit' => ['H80 x W200 x D90 cm', $all],
            'letters after' => ['200W x 90D x 80H cm', $all],
            'inches with letters after' => ['78.7"W x 35.4"D x 31.5"H', ['width' => 1999, 'depth' => 899, 'height' => 800]],
            'labels before the numbers' => ['Dimensions (W x D x H): 200 x 90 x 80 cm', $all],
            'unit before the numbers' => ['Dimensions in mm: W 200 D 90 H 80', ['width' => 200, 'depth' => 90, 'height' => 80]],
            'German' => ['Maße (B x H x T): 200 x 80 x 90 cm', $all],
            'German words' => ["Breite: 200 cm\nTiefe: 90 cm\nHöhe: 80 cm", $all],
            'Portuguese letters' => ['L 200 x A 80 x P 90 cm', $all],
            'Portuguese with a length' => ['C 90 x L 200 x A 80 cm', ['height' => 800], [900, 2000]],
            'words' => ['Width: 200 cm. Depth: 90 cm. Height: 80 cm.', $all],
            'words with the unit beside them' => ["Width (cm)\n200\nDepth (cm)\n90\nHeight (cm)\n80", $all],
            'length and depth' => ["Length: 200 cm\nDepth: 90 cm\nHeight: 80 cm", $all],
            'length and width' => ["Length: 200 cm\nWidth: 90 cm\nHeight: 80 cm", ['height' => 800], [2000, 900]],
            'one label' => ['Width: 200 cm', ['width' => 2000]],
            'a part' => ["Seat width: 60 cm\nSeat height: 45 cm", null],
            'a part and the whole' => ["Seat height: 45 cm\nHeight: 80 cm", ['height' => 800]],
            'adjustable' => ["Width: 120 cm\nHeight: 72-120 cm", ['width' => 1200]],
            'packaging' => ['Package: 210 x 100 x 20 cm', null],
            'packaging first' => ['Packaging 210 x 100 x 20 cm. The table is wide and stands on the floor of any room: 200 x 90 x 80 cm', [], [2000, 900, 800]],
            'too large' => ['Width: 90 m', null],
            'no size' => ['Made in 2024 for 3 x 4 people', null],
        ];
    }

    public function test_dollars_can_mean_inches_so_the_unit_is_not_assumed(): void
    {
        $page = fn (string $currency): string => "<meta property='og:price:amount' content='99'><meta property='og:price:currency' content='{$currency}'><h1>Desk</h1><p>W 47 D 24 H 30";

        $this->assertSame(470, $this->read($page('EUR'))?->values['width']);
        $this->assertSame([PageReader::UNIT_ASSUMED], $this->read($page('EUR'))?->notes);
        $this->assertArrayNotHasKey('width', $this->read($page('USD'))->values ?? []);
    }

    public function test_several_sizes_are_noted(): void
    {
        $reading = $this->read('<meta property="og:image" content="/a.png"><p>200 x 90 x 80 cm<p>160 x 90 x 80 cm<p>90 x 200 x 80 cm');

        $this->assertSame([2000, 900, 800], $reading?->assign['sizes'] ?? null);
        $this->assertSame([PageReader::SEVERAL_SIZES], $reading?->notes);
    }

    #[DataProvider('prices')]
    public function test_prices(string|int|float $text, string $currency, ?int $minor): void
    {
        $this->assertSame($minor, Money::parse($text, $currency));
    }

    /**
     * @return list<array{string|int|float, string, int|null}>
     */
    public static function prices(): array
    {
        return [
            ['1299', 'EUR', 129900], [1299, 'EUR', 129900], [499.9, 'EUR', 49990], [0.29, 'EUR', 29], [1.1, 'EUR', 110],
            ['1,299.00', 'USD', 129900], ['1.299,00', 'EUR', 129900], ['1.299', 'EUR', 129900], ['1 299,95 €', 'EUR', 129995],
            ["1\u{a0}299", 'SEK', 129900], ["1'299.50", 'CHF', 129950], ['€ 499,-', 'EUR', 49900], ['499.0000', 'EUR', 49900],
            ['1.234.567,89', 'EUR', 123456789], ['49,990', 'JPY', 49990], ['12.500', 'KWD', null], ['12.5', 'KWD', 12500],
            ['499.123456', 'EUR', null], ['0', 'EUR', null], ['0.00', 'EUR', null], ['-5', 'EUR', null], ['100 - 200', 'EUR', null],
            ['Ask us', 'EUR', null], ['', 'EUR', null], ['99', 'XXX', null], ['999999999999', 'EUR', null],
        ];
    }

    public function test_a_price_is_empty_when_the_variants_differ(): void
    {
        $offers = fn (string ...$prices): string => implode(',', array_map(fn (string $price): string => '{"@type":"Offer","price":"'.$price.'","priceCurrency":"EUR"}', $prices));

        $this->assertSame([10000, 'EUR'], $this->product('"offers":['.$offers('100', '100.00').']')->values['price'] ?? null);
        $this->assertNull($this->product('"offers":['.$offers('100', '120').']')->values['price'] ?? null);
        $this->assertSame([12000, 'EUR'], $this->product('"offers":[{"url":"/sofa","price":120,"priceCurrency":"EUR"},'.$offers('100').']')->values['price'] ?? null);
        $this->assertNull($this->product('"offers":{"@type":"AggregateOffer","lowPrice":100,"highPrice":200,"priceCurrency":"EUR"}')->values['price'] ?? null);
        $this->assertSame([8000, 'EUR'], $this->product('"offers":{"priceSpecification":[{"priceType":"https://schema.org/ListPrice","price":100,"priceCurrency":"EUR"},{"price":80,"priceCurrency":"EUR"}]}')->values['price'] ?? null);
    }

    public function test_of_a_product_with_variants_the_one_at_the_address_is_read(): void
    {
        $group = fn (string $url): string => '<script type="application/ld+json">{"@type":"ProductGroup","name":"Sofa","hasVariant":['
            .'{"@type":"Product","name":"Sofa blue","color":"Blue","width":"200 cm","height":"80 cm","offers":{"url":"/sofa?v=1","price":100,"priceCurrency":"EUR"},"url":"'.$url.'"},'
            .'{"@type":"Product","name":"Sofa red","color":"Red","width":"160 cm","height":"80 cm","offers":{"url":"/sofa?v=2","price":100,"priceCurrency":"EUR"},"url":"/sofa?v=2"}]}</script>';

        $this->assertEquals(
            ['name' => 'Sofa blue', 'colour' => 'Blue', 'price' => [10000, 'EUR'], 'width' => 2000, 'height' => 800],
            $this->read($group('https://shop.example/sofa'))?->values,
        );
        $this->assertEquals(['name' => 'Sofa', 'price' => [10000, 'EUR'], 'height' => 800], $this->read($group('/sofa?v=1'))?->values);
    }

    public function test_other_forms_of_structured_data(): void
    {
        $reading = $this->product('"image":{"@type":"ImageObject","contentUrl":"/a.png"},"additionalProperty":[
            {"@type":"PropertyValue","name":"Width","value":"200 cm"},{"name":"Depth (cm)","value":90},{"name":"Height","value":31.5,"unitText":"inch"},{"name":"Seat height","value":"45 cm"}]');
        $this->assertSame(['/a.png', 2000, 900, 800], array_map(fn (string $key): mixed => $reading->values[$key] ?? null, ['photo', 'width', 'depth', 'height']));

        $noUnit = $this->product('"width":200,"depth":{"value":90},"height":"80"');
        $this->assertArrayNotHasKey('width', $noUnit->values);

        $microdata = $this->read('<div itemscope itemtype="https://schema.org/Product"><h1 itemprop="name">Oak <b>shelf</b></h1><img itemprop="image" src="/shelf.png">
            <div itemprop="offers" itemscope itemtype="https://schema.org/Offer"><span itemprop="price" content="59.90">59,90</span><meta itemprop="priceCurrency" content="EUR"></div><span itemprop="color">Oak</span></div>');
        $this->assertEquals(['name' => 'Oak shelf', 'photo' => '/shelf.png', 'price' => [5990, 'EUR'], 'colour' => 'Oak'], $microdata?->values);
    }

    public function test_the_path_of_the_shop_is_the_category(): void
    {
        $reading = $this->read('<script type="application/ld+json">{"@type":"BreadcrumbList","itemListElement":[{"name":"Home"},{"item":{"name":"Sofas"}},{"name":"Sofa"}]}</script>
            <script type="application/ld+json">{"@type":"Product","name":"Sofa"}</script>');

        $this->assertSame('Home > Sofas', $reading?->values['category']);
    }

    public function test_broken_data_does_not_stop_the_reading(): void
    {
        $bad = ['{', '[]', 'null', '"text"', '{"@type":["Product",{}],"name":[[]],"image":[{}],"offers":"x","width":[],"additionalProperty":[1,{"name":[]}]}', str_repeat('[', 5000)];

        foreach ($bad as $json) {
            $reading = $this->read("<meta property=\"og:title\" content=\"Sofa\"><meta property=\"og:image\" content=\"/a.png\"><script type=\"application/ld+json\">{$json}</script>");
            $this->assertSame('Sofa', $reading?->values['name'], $json);
        }
    }

    public function test_text_in_other_encodings(): void
    {
        $html = '<meta charset="iso-8859-1"><title>Sofá</title><meta property="og:image" content="/a.png">';

        $this->assertSame('Sofá', (new PageReader)->read((string) mb_convert_encoding($html, 'ISO-8859-1', 'UTF-8'), self::URL)?->values['name']);
        $this->assertSame('Sofá', $this->read(str_replace('iso-8859-1', 'nothing-known', $html))?->values['name']);
        $this->assertSame('Sof?', $this->read("<title>Sof\xE1</title><meta property='og:image' content='/a.png'>")?->values['name']);
    }

    public function test_only_what_a_visitor_reads_is_text(): void
    {
        $page = new HtmlPage('<!-- 1 --><nav>2</nav><p>a<b>b</b> < c<br>d<script>3 "</p>"</script><div hidden>4<div>5</div></div><table><tr><td>e<td>f</table><p title=">">g<footer>6');

        $this->assertSame("ab < c\nd\ne f\ng", $page->text);
    }

    /**
     * Pages that would keep a parser busy for minutes or fill the memory.
     */
    public function test_a_hostile_page_costs_little(): void
    {
        $size = 1_000_000;
        $pages = ['<div>', '<b><p>', '<div itemscope itemprop=a>', '<b id=1><p></div>', '<a ', '<a "', '<!--', '<style></style>', '<title>', '</', '<x a=\'', '&', '<h1>a',
            '<script type="application/ld+json">[]</script>', "Width: 1\n", '1 x 1 x ', '1x', '9', 'W 1 ', "\n", '"', '=<a =', 'Width ', '(W x D x H)'];
        memory_reset_peak_usage();
        $before = memory_get_usage();
        $start = microtime(true);

        foreach ($pages as $part) {
            $this->read(str_repeat('<p>', 400).str_repeat($part, intdiv($size, strlen($part))));
            $this->assertLessThan(2, microtime(true) - $start, $part);
            $start = microtime(true);
        }

        $this->assertLessThan(150_000_000, memory_get_peak_usage() - $before);
    }

    private function fixture(string $name): Reading
    {
        return $this->read((string) file_get_contents(base_path("tests/fixtures/products/{$name}.html"))) ?? $this->fail('Nothing was read.');
    }

    private function product(string $json): Reading
    {
        return $this->read('<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Sofa",'.$json.'}</script>') ?? $this->fail('Nothing was read.');
    }

    private function read(string $html): ?Reading
    {
        return (new PageReader)->read($html, self::URL);
    }
}
