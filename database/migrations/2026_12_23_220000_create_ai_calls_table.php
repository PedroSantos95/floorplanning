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
        Schema::create('ai_calls', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            // The user while the call is not over. Unique, so there is one at a time.
            $table->foreignId('active_user_id')->nullable()->unique()->constrained('users')->cascadeOnDelete();
            $table->string('purpose', 50);
            $table->char('fingerprint', 64);
            $table->string('status', 10);
            $table->string('failure', 20)->nullable();
            $table->json('answer')->nullable();
            $table->unsignedInteger('duration_ms')->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'purpose', 'fingerprint']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('ai_calls');
    }
};
