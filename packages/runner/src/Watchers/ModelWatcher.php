<?php

declare(strict_types=1);

namespace Tinkerbench\Runner\Watchers;

use Illuminate\Contracts\Events\Dispatcher;
use Illuminate\Contracts\Foundation\Application;
use Tinkerbench\Runner\FeedItems\ModelFeedItem;

class ModelWatcher implements Watcher
{
    /**
     * Eloquent fires "eloquent.retrieved: <class>" once for every model it builds from a database
     * row, so the wildcard counts hydrations, not queries.
     */
    public function register(Application $app, callable $emit): void
    {
        $app->make(Dispatcher::class)->listen('eloquent.retrieved: *', function (string $event, array $data) use ($emit): void {
            /** @var object $model */
            $model = $data[0];

            $emit(new ModelFeedItem($model::class));
        });
    }
}
