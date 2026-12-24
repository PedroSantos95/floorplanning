<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     *
     * The custom model of a product, which goes when the product goes.
     */
    public function up(): void
    {
        Schema::create('parts_lists', function (Blueprint $table) {
            $table->id();
            $table->foreignId('product_id')->unique()->constrained()->cascadeOnDelete();
            // Counts the lists that were built for this product.
            $table->unsignedInteger('version')->default(1);
            $table->json('parts');
            $table->json('outline');
            $table->json('top');
            // The photo it was built from, as in `products.image_path`.
            $table->string('photo');
            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('parts_lists');
    }
};
