<?php

use App\Http\Controllers\AiCallController;
use App\Http\Controllers\HomeController;
use App\Http\Controllers\PartsListController;
use App\Http\Controllers\PlanDetectionController;
use App\Http\Controllers\PlanImageController;
use App\Http\Controllers\ProductController;
use App\Http\Controllers\ShareLinkController;
use App\Http\Controllers\VariantController;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;

Route::get('/', fn () => Auth::check() ? to_route('dashboard') : Inertia::render('Welcome'))->name('home');

Route::middleware(['auth', 'verified'])->group(function () {
    Route::get('dashboard', [HomeController::class, 'index'])->name('dashboard');

    Route::post('homes', [HomeController::class, 'store'])->name('homes.store');

    Route::prefix('homes/{home}')->name('homes.')->whereNumber(['home', 'variant', 'planImage', 'shareLink'])->scopeBindings()->group(function () {
        Route::get('/', [HomeController::class, 'show'])->can('view', 'home')->name('show');
        Route::patch('/', [HomeController::class, 'update'])->can('update', 'home')->name('update');
        Route::delete('/', [HomeController::class, 'destroy'])->can('delete', 'home')->name('destroy');
        Route::put('plan', [HomeController::class, 'savePlan'])->can('update', 'home')->name('plan.save');
        Route::put('settings', [HomeController::class, 'saveSettings'])->can('update', 'home')->name('settings.save');
        Route::post('variants', [VariantController::class, 'store'])->can('update', 'home')->name('variants.store');
        Route::patch('variants/{variant}', [VariantController::class, 'update'])->can('update', 'home')->name('variants.update');
        Route::delete('variants/{variant}', [VariantController::class, 'destroy'])->can('update', 'home')->name('variants.destroy');
        Route::post('variants/{variant}/duplicate', [VariantController::class, 'duplicate'])->can('update', 'home')->name('variants.duplicate');
        Route::put('variants/{variant}/open', [VariantController::class, 'open'])->can('update', 'home')->name('variants.open');
        Route::put('variants/{variant}/items', [HomeController::class, 'saveItems'])->can('update', 'home')->name('variants.items.save');
        Route::put('variants/{variant}/dismissals', [HomeController::class, 'saveDismissals'])->can('update', 'home')->name('variants.dismissals.save');
        Route::put('variants/{variant}/owned', [HomeController::class, 'saveOwned'])->can('update', 'home')->name('variants.owned.save');
        Route::get('share-links', [ShareLinkController::class, 'index'])->can('view', 'home')->name('share-links.index');
        Route::post('variants/{variant}/share-links', [ShareLinkController::class, 'store'])
            ->middleware('throttle:30,1')
            ->can('update', 'home')
            ->name('share-links.store');
        Route::delete('share-links/{shareLink}', [ShareLinkController::class, 'destroy'])->can('update', 'home')->name('share-links.destroy');
        Route::post('image', [PlanImageController::class, 'store'])->can('update', 'home')->name('image.store');
        Route::get('image/{planImage}', [PlanImageController::class, 'show'])->can('view', 'home')->name('image.show');
        Route::delete('image/{planImage}', [PlanImageController::class, 'destroy'])->can('update', 'home')->name('image.destroy');
        Route::put('image/{planImage}/placement', [PlanImageController::class, 'savePlacement'])->can('update', 'home')->name('image.placement.save');
        Route::post('image/{planImage}/detection', [PlanDetectionController::class, 'store'])->can('update', 'home')->name('image.detect');
    });

    Route::get('ai/calls/{aiCall}', [AiCallController::class, 'show'])
        ->whereNumber('aiCall')
        ->can('view', 'aiCall')
        ->name('ai.calls.show');
    Route::prefix('products')->name('products.')->whereNumber('product')->group(function () {
        Route::post('read', [ProductController::class, 'read'])->name('read');
        Route::post('find-size', [ProductController::class, 'findSize'])->name('find-size');
        Route::post('/', [ProductController::class, 'store'])->name('store');
        Route::put('{product}', [ProductController::class, 'update'])->can('update', 'product')->name('update');
        Route::put('{product}/price', [ProductController::class, 'updatePrice'])->can('update', 'product')->name('price.update');
        Route::delete('{product}', [ProductController::class, 'destroy'])->can('delete', 'product')->name('destroy');
        Route::post('{product}/parts-list', [PartsListController::class, 'ask'])->can('update', 'product')->name('parts-list.ask');
        Route::put('{product}/parts-list', [PartsListController::class, 'build'])->can('update', 'product')->name('parts-list.build');
        Route::get('{product}/photo', [ProductController::class, 'photo'])->can('view', 'product')->name('photo');
    });
});

require __DIR__.'/settings.php';
