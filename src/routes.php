<?php
use ParagonIE\PasetoWeb\Handlers\{
    Demo,
    HomePage
};

// Routes

/** @var \Slim\App $app */
$app->redirect('/rfc[/{path:.*}]', '/', 301);
$app->any('/demo', Demo::class);
$app->get('/', HomePage::class);
$app->get('', HomePage::class);

