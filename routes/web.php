<?php

use App\Http\Controllers\AiCallController;
use App\Http\Controllers\HomeController;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;

Route::get('/', fn () => Auth::check() ? to_route('dashboard') : Inertia::render('Welcome'))->name('home');

Route::middleware(['auth', 'verified'])->group(function () {
    Route::get('dashboard', [HomeController::class, 'index'])->name('dashboard');

    Route::post('homes', [HomeController::class, 'store'])->name('homes.store');

    Route::prefix('homes/{home}')->name('homes.')->whereNumber(['home', 'variant'])->scopeBindings()->group(function () {
        Route::get('/', [HomeController::class, 'show'])->can('view', 'home')->name('show');
        Route::patch('/', [HomeController::class, 'update'])->can('update', 'home')->name('update');
        Route::delete('/', [HomeController::class, 'destroy'])->can('delete', 'home')->name('destroy');
        Route::put('plan', [HomeController::class, 'savePlan'])->can('update', 'home')->name('plan.save');
        Route::put('variants/{variant}/items', [HomeController::class, 'saveItems'])->can('update', 'home')->name('variants.items.save');
    });

    Route::get('ai/calls/{aiCall}', [AiCallController::class, 'show'])
        ->whereNumber('aiCall')
        ->can('view', 'aiCall')
        ->name('ai.calls.show');
});

require __DIR__.'/settings.php';
