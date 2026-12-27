<?php

declare(strict_types=1);

namespace Tinkerbench\Runner\FeedItems;

use Tinkerbench\Runner\FeedItemKind;

class ModelFeedItem extends FeedItem
{
    /** Models of this class hydrated in the run; incremented by SnippetRunRecorder as repeats fold in. */
    public int $count = 1;

    public function __construct(
        public string $model,
    ) {}

    public function toArray(): array
    {
        return [
            'kind' => FeedItemKind::Model->value,
            'model' => $this->model,
            'count' => $this->count,
            'line' => $this->line,
        ];
    }
}
