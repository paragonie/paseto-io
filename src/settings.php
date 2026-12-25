<?php
return [
    'settings' => [
        'displayErrorDetails' => true, // set to false in production
        'addContentLengthHeader' => false, // Allow the web server to send the content-length header

        'twig' => [
            'loader' => new Twig\Loader\FilesystemLoader([
                PASETO_IO_ROOT . '/templates/'
            ]),
            'globals' => [
                'rfcdrafts' => include __DIR__ . '/rfcdrafts.php'
            ],
            'filters' => [],
            'functions' => []
        ],

        // Monolog settings
        'logger' => [
            'name' => 'slim-app',
            'path' => isset($_ENV['docker']) ? 'php://stdout' : __DIR__ . '/../logs/app.log',
            'level' => \Monolog\Level::Debug,
        ],
    ],
];
