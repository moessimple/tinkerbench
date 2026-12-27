<?php

declare(strict_types=1);

use Illuminate\Database\Eloquent\Relations\Pivot;
use Tinkerbench\Runner\FeedItems\FeedItem;
use Tinkerbench\Runner\FeedItems\ModelFeedItem;
use Tinkerbench\Runner\Watchers\ModelWatcher;

/**
 * @return list<FeedItem>
 */
function captureModelItems(Closure $trigger): array
{
    $emitted = [];

    (new ModelWatcher())->register(app(), function (FeedItem $item) use (&$emitted): void {
        $emitted[] = $item;
    });

    $trigger();

    return $emitted;
}

it('emits one model item per hydrated model, without a line of its own', function (): void {
    // hydrate() is what every Eloquent query runs its rows through, so no database is needed.
    $items = captureModelItems(function (): void {
        Pivot::query()->hydrate([['id' => 1], ['id' => 2]]);
    });

    expect($items)->toHaveCount(2)
        ->and($items[0])->toBeInstanceOf(ModelFeedItem::class)
        ->and($items[0]->toArray())->toBe([
            'kind' => 'model',
            'model' => Pivot::class,
            'count' => 1,
            'line' => null,
        ]);
});

it('ignores a model that was not hydrated from a row', function (): void {
    $items = captureModelItems(function (): void {
        new Pivot(['id' => 1]);
    });

    expect($items)->toBe([]);
});
