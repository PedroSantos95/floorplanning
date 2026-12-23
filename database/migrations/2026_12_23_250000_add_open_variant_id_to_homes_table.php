<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations. Without a foreign key on purpose: SQLite would have
     * to build the table of homes anew for it, and `Home::openVariant()`
     * ignores a variant that is gone.
     */
    public function up(): void
    {
        Schema::table('homes', function (Blueprint $table) {
            $table->unsignedBigInteger('open_variant_id')->nullable();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('homes', function (Blueprint $table) {
            $table->dropColumn('open_variant_id');
        });
    }
};
