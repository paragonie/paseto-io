<?php
declare(strict_types=1);
namespace ParagonIE\PasetoWeb\Handlers;

use ParagonIE\PasetoWeb\Locator;
use Slim\Http\Request;
use Slim\Http\Response;

/**
 * Class Demo
 * @package ParagonIE\PasetoWeb
 */
class Demo
{
    /**
     * People paste keys into this page, so only our own script may run. It can't
     * use fetch() or load images, and Trusted Types stop it from turning text
     * into HTML. The stylesheets and icons come from the CDN that base.twig uses.
     */
    const CONTENT_SECURITY_POLICY = "default-src 'none'; " .
        "script-src 'self'; " .
        "style-src 'self' https://maxcdn.bootstrapcdn.com; " .
        "font-src https://maxcdn.bootstrapcdn.com; " .
        "img-src data:; " .
        "connect-src 'none'; " .
        "form-action 'none'; " .
        "base-uri 'none'; " .
        "frame-ancestors 'none'; " .
        "require-trusted-types-for 'script'; " .
        "trusted-types 'none'";

    /**
     * @param Request $request
     * @param Response $response
     * @param array $args
     *
     * @return Response
     * @throws \Twig_Error_Loader
     * @throws \Twig_Error_Runtime
     * @throws \Twig_Error_Syntax
     */
    public function __invoke(
        Request $request,
        Response $response,
        array $args = []
    ): Response {
        // Changes with the files, so browsers don't use old cached copies
        $version = '';
        $public = dirname(__DIR__, 3) . '/public/sandbox/';
        if (is_file($public . 'sandbox.js')) { // see sandbox/README.md for how to build it
            $version = substr(hash('sha256',
                hash_file('sha256', $public . 'sandbox.js') . hash_file('sha256', $public . 'sandbox.css')
            ), 0, 12);
        }
        Locator::getTwig()->display('demo.twig', ['active' => 'demo', 'version' => $version]);
        return $response
            ->withHeader('Content-Security-Policy', self::CONTENT_SECURITY_POLICY)
            ->withHeader('Referrer-Policy', 'no-referrer')
            ->withHeader('X-Content-Type-Options', 'nosniff');
    }
}
