<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations. In variants from before, everything is still to buy.
     */
    public function up(): void
    {
        Schema::table('variants', function (Blueprint $table) {
            $table->json('owned')->default('[]');
            $table->unsignedInteger('owned_version')->default(1);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('variants', function (Blueprint $table) {
            $table->dropColumn(['owned', 'owned_version']);
        });
    }
};
