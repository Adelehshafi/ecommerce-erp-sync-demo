<?php

return [
    // General VAT rate in Iran for 1405. A budget law can change it.
    'vat_percent' => 10,

    // A price that moves more than this waits for a manager.
    'max_price_change_percent' => 25,
    'min_margin_percent' => 12,

    // Waits before the next attempts; the last one repeats. The shop's computer is off at
    // night, so a message is only given up after two days, not after three failures.
    'retry_minutes' => [2, 5, 15],
    'give_up_after_hours' => 48,

    // While the shop is offline its sales cannot be seen, so the site leaves
    // the last pair of every size to the shop.
    'offline_after_minutes' => 3,
    'offline_buffer' => 1,

    'accounting' => [
        'driver' => env('ACCOUNTING_DRIVER', 'rest'), // holoo, sepidar or rest
        'webhook_secret' => env('ACCOUNTING_WEBHOOK_SECRET', ''),
        'webhook_tolerance_seconds' => 300,

        'holoo' => [
            'url' => env('HOLOO_URL', 'http://localhost:8080/TncHoloo/api'),
            'username' => env('HOLOO_USERNAME', ''),
            'password' => env('HOLOO_PASSWORD', ''),
            'database' => env('HOLOO_DATABASE', 'Holoo1'),
            'customer' => env('HOLOO_CUSTOMER_ERPCODE', ''),
            'bank_account' => env('HOLOO_BANK_SARFASL', ''),
        ],

        'sepidar' => [
            'url' => env('SEPIDAR_URL', 'http://localhost:7373/api'),
            'token' => env('SEPIDAR_TOKEN', ''),
            'integration_id' => env('SEPIDAR_INTEGRATION_ID', ''),
            'arbitrary_code' => env('SEPIDAR_ARBITRARY_CODE', ''),
            'enc_arbitrary_code' => env('SEPIDAR_ENC_ARBITRARY_CODE', ''),
            'customer' => (int) env('SEPIDAR_CUSTOMER_ID', 1),
            'currency' => (int) env('SEPIDAR_CURRENCY_ID', 1),
            'sale_type' => (int) env('SEPIDAR_SALE_TYPE_ID', 1),
            'stock' => (int) env('SEPIDAR_STOCK_ID', 1),
        ],

        'rest' => [
            'url' => env('ACCOUNTING_URL', 'http://localhost:9000'),
            'token' => env('ACCOUNTING_TOKEN', ''),
        ],
    ],

    'site' => [
        'url' => env('SITE_URL', 'http://localhost:8080'),
        'key' => env('WOOCOMMERCE_KEY', ''),
        'secret' => env('WOOCOMMERCE_SECRET', ''),
        'webhook_secret' => env('WOOCOMMERCE_WEBHOOK_SECRET', ''),
        // The unit the shop shows its prices in: IRT is Toman, IRR is Rial.
        'currency' => env('WOOCOMMERCE_CURRENCY', 'IRT'),
    ],

    'torob' => [
        'webhook_url' => env('TOROB_WEBHOOK_URL', 'https://api.torob.com/update/webhook/v1/'),
        'webhook_token' => env('TOROB_WEBHOOK_TOKEN', ''),
        // Published in github.com/torob/Torob-Sync, file torob_api_token_guide.md
        'public_key' => env('TOROB_PUBLIC_KEY', 'MCowBQYDK2VwAyEAt6Mu4T0pBORY11W+QeM35UsmLO3vsf+6yKpFDEImFk0='),
        // The host Torob calls. Taken from here and never from the request's own Host header.
        'audience' => env('TOROB_AUDIENCE', parse_url((string) env('APP_URL', 'http://localhost'), PHP_URL_HOST)),
    ],

    'seller' => [
        'name' => env('SELLER_NAME', 'Rahsepar Shoes (sample store)'),
        // Six characters issued by the tax portal. This one is a placeholder.
        'tax_memory_id' => env('TAX_MEMORY_ID', 'A00000'),
    ],
];
