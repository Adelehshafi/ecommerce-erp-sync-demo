<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('products', function (Blueprint $table): void {
            $table->id();
            $table->string('code', 40)->unique();
            $table->string('title');
            $table->string('category');
            $table->timestamps();
        });

        Schema::create('variants', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('product_id')->constrained()->cascadeOnDelete();
            $table->string('sku', 40)->unique();
            $table->string('erp_code', 40)->unique();
            $table->string('color', 40);
            $table->string('size', 10);
            $table->string('image');
            $table->unsignedBigInteger('price')->comment('Rial, before VAT');
            $table->unsignedBigInteger('cost')->comment('Rial');
            // Signed on purpose: if the shop and the site both sell the last pair,
            // the ledger must say -1 so that a person can act on it.
            $table->integer('on_hand')->default(0);
            $table->unsignedInteger('reserved')->default(0);
            $table->unsignedInteger('safety_stock')->default(0);
            // Highest event number seen for each kind of fact. Events can arrive out of order.
            $table->unsignedBigInteger('stock_sequence')->default(0);
            $table->unsignedBigInteger('count_sequence')->default(0);
            $table->unsignedBigInteger('price_sequence')->default(0);
            $table->timestamps();
        });

        // Append-only ledger. The unique index makes counting one sale twice impossible.
        Schema::create('stock_movements', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('variant_id')->constrained()->cascadeOnDelete();
            $table->integer('change');
            $table->string('reason', 20);
            $table->string('reference', 80);
            $table->timestamp('created_at');
            $table->unique(['variant_id', 'reason', 'reference']);
        });

        // What each channel was last told, so a mismatch can be seen without asking it.
        Schema::create('channel_listings', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('variant_id')->constrained()->cascadeOnDelete();
            $table->string('channel', 10);
            $table->string('external_id', 80)->nullable();
            $table->unsignedInteger('stock')->default(0);
            $table->unsignedBigInteger('price')->default(0)->comment('Rial, with VAT');
            $table->timestamp('synced_at')->nullable();
            $table->unique(['variant_id', 'channel']);
        });

        Schema::create('orders', function (Blueprint $table): void {
            $table->id();
            $table->uuid()->unique();
            $table->string('number', 20)->unique();
            $table->string('idempotency_key', 80)->unique();
            $table->char('request_hash', 64);
            $table->string('customer_name');
            $table->string('customer_phone', 20);
            $table->string('customer_address')->nullable();
            $table->unsignedBigInteger('total')->comment('Rial, with VAT');
            $table->string('status', 20);
            $table->timestamp('invoice_requested_at')->nullable();
            $table->string('erp_invoice', 80)->nullable();
            $table->timestamps();
        });

        Schema::create('order_items', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('order_id')->constrained()->cascadeOnDelete();
            $table->foreignId('variant_id')->constrained()->restrictOnDelete();
            $table->unsignedInteger('quantity');
            $table->unsignedBigInteger('unit_price')->comment('Rial');
            $table->unsignedBigInteger('discount')->default(0)->comment('Rial, whole line');
        });

        Schema::create('inbound_events', function (Blueprint $table): void {
            $table->id();
            $table->string('source', 20);
            $table->string('event_id', 80);
            $table->string('type', 40);
            $table->string('outcome', 20);
            $table->json('payload');
            $table->timestamp('created_at');
            $table->unique(['source', 'event_id']);
        });

        Schema::create('outbox_messages', function (Blueprint $table): void {
            $table->id();
            $table->string('channel', 10);
            $table->string('subject', 40);
            $table->string('status', 12);
            // Filled only while the message waits: ten changes to one shoe need one message.
            $table->string('pending_key', 60)->nullable()->unique();
            $table->unsignedTinyInteger('attempts')->default(0);
            $table->timestamp('next_attempt_at');
            $table->uuid('claim')->nullable()->index();
            $table->string('last_error')->nullable();
            $table->timestamps();
            $table->index(['channel', 'status', 'next_attempt_at']);
        });

        Schema::create('price_holds', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('variant_id')->constrained()->cascadeOnDelete();
            $table->unsignedBigInteger('current_price');
            $table->unsignedBigInteger('proposed_price');
            $table->string('risk', 20);
            $table->string('source', 20);
            $table->string('status', 12);
            $table->timestamps();
        });

        // Codes the accounting software knows and the site does not.
        Schema::create('unmapped_codes', function (Blueprint $table): void {
            $table->id();
            $table->string('code', 40)->unique();
            $table->unsignedInteger('seen')->default(1);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        foreach (['unmapped_codes', 'price_holds', 'outbox_messages', 'inbound_events', 'order_items', 'orders', 'channel_listings', 'stock_movements', 'variants', 'products'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};
