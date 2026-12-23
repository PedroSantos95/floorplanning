<?php

/**
 * The server for CurlTransportTest.
 */
header('Content-Type: text/html; charset=utf-8');
header_remove('X-Powered-By');

switch (parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH)) {
    case '/echo':
        echo json_encode([
            'host' => $_SERVER['HTTP_HOST'],
            'agent' => $_SERVER['HTTP_USER_AGENT'],
            'headers' => array_keys(getallheaders()),
        ]);
        break;

    case '/redirect':
        header('Location: /echo', true, 302);
        break;

    case '/large':
        echo str_repeat('a', (int) $_GET['bytes']);
        break;

    case '/packed':
        header('Content-Encoding: gzip');
        echo gzencode(str_repeat('a', 5_000_000));
        break;

    case '/slow':
        sleep(3);
        break;
}
