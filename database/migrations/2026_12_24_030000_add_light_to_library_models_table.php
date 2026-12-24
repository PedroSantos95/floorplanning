<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations. Lamps that are already stored get their light here,
     * so that they shine before the library is seeded again.
     */
    public function up(): void
    {
        Schema::table('library_models', function (Blueprint $table) {
            $table->json('light')->nullable();
        });

        $lights = [
            'floor-lamp-shade' => ['kind' => 'point', 'at' => [0, 1390, 0], 'strength' => 1],
            'floor-lamp-arc' => ['kind' => 'spot', 'at' => [0, 1640, 410], 'strength' => 1.2],
            'table-lamp-shade' => ['kind' => 'point', 'at' => [0, 360, 0], 'strength' => 0.5],
            'table-lamp-desk' => ['kind' => 'spot', 'at' => [0, 365, 128], 'strength' => 0.5],
            'ceiling-lamp-pendant' => ['kind' => 'spot', 'at' => [0, 92, 0], 'strength' => 3],
            'ceiling-lamp-flat' => ['kind' => 'spot', 'at' => [0, 35, 0], 'strength' => 3],
            'ceiling-lamp-bar' => ['kind' => 'spot', 'at' => [0, 60, 0], 'strength' => 3],
        ];

        foreach ($lights as $id => $light) {
            DB::table('library_models')->where('id', $id)->update([
                'light' => json_encode($light, JSON_THROW_ON_ERROR),
            ]);
        }
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('library_models', function (Blueprint $table) {
            $table->dropColumn('light');
        });
    }
};
