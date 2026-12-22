<?php

namespace App\Enums;

enum MovementReason: string
{
    case ShopSale = 'shop_sale';
    case ShopReturn = 'shop_return';
    case OnlineSale = 'online_sale';
    case Count = 'count';
}
