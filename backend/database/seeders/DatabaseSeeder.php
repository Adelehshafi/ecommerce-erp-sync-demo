<?php

namespace Database\Seeders;

use App\Enums\Channel;
use App\Models\Product;
use App\Models\User;
use App\Models\Variant;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;

/** The same shelf as the live page: frontend/ reads this catalog file too. */
class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $user = User::query()->create(['name' => 'Store Manager', 'email' => 'manager@example.com', 'password' => Str::random(40)]);
        $variation = 0;

        foreach (File::json(database_path('data/catalog.json'))['products'] as $row => $data) {
            $product = Product::query()->create(['code' => $data['code'], 'title' => $data['title'], 'category' => $data['category']]);

            foreach ($data['colors'] as $color) {
                foreach ($color['sizes'] as $size) {
                    $variation++;
                    $variant = $product->variants()->create([
                        'sku' => Str::upper(Str::before($data['code'], '-'))."-{$color['code']}-{$size['size']}", 'erp_code' => (string) (1000 + $variation),
                        'color' => $color['name'], 'size' => $size['size'], 'image' => $color['image'],
                        'price' => $data['price'], 'cost' => $data['cost'], 'on_hand' => $size['on_hand'],
                    ]);
                    $this->list($variant->refresh(), $size['shown'] ?? [], ($row + 101).':'.($variation + 5000));
                }
            }
        }

        // Shown once. The site gets a token that can place orders and nothing else.
        foreach (['manage', 'orders'] as $ability) {
            $this->command->info("Token for {$ability}: ".$user->createToken($ability, [$ability])->plainTextToken);
        }
    }

    /** @param array<string, int> $shown what a channel wrongly shows, to have something to repair */
    private function list(Variant $variant, array $shown, string $siteId): void
    {
        foreach ([Channel::Site, Channel::Torob] as $channel) {
            $variant->listings()->create([
                'channel' => $channel, 'external_id' => $channel === Channel::Site ? $siteId : $variant->sku,
                'stock' => $shown[$channel->value] ?? $variant->available(), 'price' => $variant->finalPrice(), 'synced_at' => now()->subMinutes(20),
            ]);
        }
    }
}
