<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations. Database\Seeders\LibrarySeeder fills the table.
     */
    public function up(): void
    {
        Schema::create('library_models', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->unsignedInteger('position');
            $table->string('name');
            $table->string('category')->index();
            $table->string('source_url');
            $table->string('author');
            $table->string('licence');
            $table->date('licence_checked_on');

            foreach (['width', 'depth', 'height'] as $axis) {
                $table->unsignedInteger("{$axis}_mm");
                $table->unsignedInteger("min_{$axis}_mm");
                $table->unsignedInteger("max_{$axis}_mm");
            }

            $table->string('mount');
            $table->boolean('emits_light');
            $table->boolean('tintable');
            $table->boolean('keeps_proportions');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('library_models');
    }
};
