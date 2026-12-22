<?php

namespace App\Enums;

enum MessageStatus: string
{
    case Pending = 'pending';
    case Sending = 'sending';
    case Delivered = 'delivered';
    /** A newer message for the same item will carry the latest values. */
    case Superseded = 'superseded';
    /** Out of attempts, or refused by the other side: a person has to look. */
    case Dead = 'dead';
}
