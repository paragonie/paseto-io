<?php
use ParagonIE\PasetoWeb\Locator;
use Slim\Container;

// DIC configuration
/** @var \Slim\App $app */
/** @var Container $container */

$container = $app->getContainer();

$container['twig'] = function (Container $c): Twig\Environment {
    $settings = $c->get('settings')['twig'];
    $twigEnv = new Twig\Environment($settings['loader']);

    foreach ($settings['filters'] as $name => $func) {
        if ($func instanceof Twig\TwigFilter) {
            $twigEnv->addFilter($func);
        } elseif (is_callable($func)) {
            $twigEnv->addFilter(
                new Twig\TwigFilter($name, $func)
            );
        }
    }

    foreach ($settings['functions'] as $name => $func) {
        if ($func instanceof Twig\TwigFunction) {
            $twigEnv->addFunction($func);
        } elseif (is_callable($func)) {
            $twigEnv->addFunction(
                new Twig\TwigFunction($name, $func)
            );
        }
    }

    foreach ($settings['globals'] as $key => $value) {
        $twigEnv->addGlobal($key, $value);
    }

    return $twigEnv;
};
Locator::setTwig($container['twig']);

// monolog
$container['logger'] = function ($c) {
    /** @var Container $c */
    $settings = $c->get('settings')['logger'];
    $logger = new Monolog\Logger($settings['name']);
    $logger->pushProcessor(new Monolog\Processor\UidProcessor());
    $logger->pushHandler(new Monolog\Handler\StreamHandler($settings['path'], $settings['level']));
    return $logger;
};
