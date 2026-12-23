<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     *
     * Items keep the id of a product that was deleted, and undo can bring such
     * an item back. This says that the id was the user's own. Nothing else of
     * the product is kept.
     */
    public function up(): void
    {
        Schema::create('deleted_products', function (Blueprint $table) {
            $table->unsignedBigInteger('product_id')->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('deleted_products');
    }
};
