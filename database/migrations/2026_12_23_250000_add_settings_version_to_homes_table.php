<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations. The editor could not change settings before.
     */
    public function up(): void
    {
        Schema::table('homes', function (Blueprint $table) {
            $table->unsignedInteger('settings_version')->default(1);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('homes', function (Blueprint $table) {
            $table->dropColumn('settings_version');
        });
    }
};
