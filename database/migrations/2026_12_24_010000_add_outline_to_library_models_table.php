<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations. Models that are already stored get their outline
     * here, so that the fit checks are right before the library is seeded
     * again. Without one a model is a rectangle.
     */
    public function up(): void
    {
        Schema::table('library_models', function (Blueprint $table) {
            $table->json('outline')->nullable();
        });

        DB::table('library_models')->whereIn('id', [
            'dining-table-round',
            'coffee-table-round',
            'coffee-table-side',
            'floor-lamp-shade',
            'table-lamp-shade',
            'ceiling-lamp-pendant',
            'ceiling-lamp-flat',
            'plant-tall',
            'plant-snake',
            'plant-small',
            'rug-round',
        ])->update(['outline' => '"oval"']);

        DB::table('library_models')->where('id', 'sofa-chaise')->update([
            'outline' => '[[0,0],[1,0],[1,1],[0.645,1],[0.645,0.563],[0,0.563]]',
        ]);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('library_models', function (Blueprint $table) {
            $table->dropColumn('outline');
        });
    }
};
