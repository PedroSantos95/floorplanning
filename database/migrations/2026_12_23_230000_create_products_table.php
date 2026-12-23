<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::create('products', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->text('url')->nullable();
            // An address is too long for an index.
            $table->char('url_hash', 64)->nullable();
            $table->string('name');
            // In whole minor units, such as cents.
            $table->unsignedBigInteger('price')->nullable();
            $table->char('currency', 3)->nullable();
            $table->unsignedInteger('width_mm');
            $table->unsignedInteger('depth_mm');
            $table->unsignedInteger('height_mm');
            $table->string('colour')->nullable();
            // The shop's own words, and one of the library's categories.
            $table->string('category')->nullable();
            $table->string('ai_category')->nullable();
            $table->string('image_path')->nullable();
            $table->json('source');
            $table->timestamp('fetched_at')->nullable();
            $table->timestamps();

            $table->unique(['user_id', 'url_hash']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('products');
    }
};
