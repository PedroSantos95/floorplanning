<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations. Models that are already stored get their layer here,
     * so that snapping is right before the library is seeded again.
     */
    public function up(): void
    {
        Schema::table('library_models', function (Blueprint $table) {
            $table->string('layer')->default('beside');
        });

        DB::table('library_models')->where('category', 'rug')->update(['layer' => 'under']);
        DB::table('library_models')->where('category', 'ceiling-lamp')->update(['layer' => 'above']);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('library_models', function (Blueprint $table) {
            $table->dropColumn('layer');
        });
    }
};
