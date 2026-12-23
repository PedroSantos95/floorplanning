<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    private const array COLUMNS = [
        'height_mm',
        'standing_eye_height_mm',
        'seated_eye_height_mm',
        'child_eye_height_mm',
        'wheelchair_eye_height_mm',
    ];

    /**
     * Run the migrations. An empty column means the default in App\Models\User.
     */
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            foreach (self::COLUMNS as $column) {
                $table->unsignedSmallInteger($column)->nullable();
            }
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn(self::COLUMNS);
        });
    }
};
