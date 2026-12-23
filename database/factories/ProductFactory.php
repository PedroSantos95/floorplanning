<?php

namespace Database\Factories;

use App\Models\Product;
use App\Models\User;
use App\Products\ProductValues;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Product>
 */
class ProductFactory extends Factory
{
    /**
     * Define the model's default state: a product that was typed by hand.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'user_id' => User::factory(),
            'name' => 'Synthetic sofa',
            'price' => 49900,
            'currency' => 'EUR',
            'width_mm' => 2000,
            'depth_mm' => 900,
            'height_mm' => 800,
            'source' => array_fill_keys(['name', 'price', 'width', 'depth', 'height'], ProductValues::FROM_USER),
        ];
    }

    /** A product whose values were read from this page. */
    public function readFrom(string $url): static
    {
        return $this->state([
            'url' => $url,
            'url_hash' => Product::hashOf($url),
            'source' => array_fill_keys(['name', 'price', 'width', 'depth', 'height'], ProductValues::FROM_STRUCTURED_DATA),
            'fetched_at' => now(),
        ]);
    }
}
