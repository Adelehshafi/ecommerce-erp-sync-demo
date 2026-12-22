<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;

/**
 * An accounting code without a product on the site. One of them must not stop a whole invoice.
 *
 * @property string $code
 * @property int $seen
 */
class UnmappedCode extends Model
{
    protected $guarded = [];

    public static function note(string $code): void
    {
        self::query()->upsert([['code' => $code]], ['code'], ['seen' => DB::raw('unmapped_codes.seen + 1')]);
    }
}
