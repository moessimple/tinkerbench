<?php

declare(strict_types=1);

use Tinkerbench\Runner\FeedItems\ModelFeedItem;

it('serializes to the model feed-item shape', function (): void {
    $item = new ModelFeedItem('Some\Fixture\Model');
    $item->line = 4;

    expect($item->toArray())->toBe([
        'kind' => 'model',
        'model' => 'Some\Fixture\Model',
        'count' => 1,
        'line' => 4,
    ]);
});

it('reflects an incremented count', function (): void {
    $item = new ModelFeedItem('Some\Fixture\Model');
    $item->count++;

    expect($item->toArray()['count'])->toBe(2);
});
