<?php

namespace App\Products;

/**
 * Why a page could not be read. The words for the user are in `lang/en.json`
 * under `product.failed_<value>`.
 */
enum ReadFailure: string
{
    /** The text is not a web address, or not one of `http` and `https`. */
    case InvalidAddress = 'invalid_address';

    /** The address, or one it leads to, is not on the public internet. */
    case UnsafeAddress = 'unsafe_address';

    case UnknownHost = 'unknown_host';
    case Refused = 'refused';
    case NotFound = 'not_found';

    /** No connection, or an answer that only says that something went wrong. */
    case Unavailable = 'unavailable';

    case Timeout = 'timeout';
    case TooLarge = 'too_large';
    case TooManyRedirects = 'too_many_redirects';
    case WrongType = 'wrong_type';

    /** The page was read and does not describe a product. */
    case NothingFound = 'nothing_found';

    /** The user has fetched too many pages in a short time. */
    case TooMany = 'too_many';
}
