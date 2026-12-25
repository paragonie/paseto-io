<?php
declare(strict_types=1);
namespace ParagonIE\PasetoWeb;

use Twig\Environment;

/**
 * Class Locator
 * @package ParagonIE\PasetoWeb
 */
class Locator
{
    /**
     * @var Environment $twig
     */
    protected static $twig;

    /**
     * @param Environment $twig
     * @return void
     */
    public static function setTwig(Environment $twig): void
    {
        self::$twig = $twig;
    }

    public static function getTwig(): Environment
    {
        return self::$twig;
    }
}
