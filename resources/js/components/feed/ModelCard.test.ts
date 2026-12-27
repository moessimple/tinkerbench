import { fireEvent, render, screen } from '@testing-library/vue';
import { expect, it, vi } from 'vitest';
import type { FeedItem } from '@/types';
import ModelCard from './ModelCard.vue';

// Card has its own test (Card.test.ts); stubbed so this test only proves ModelCard's content.
vi.mock('../Card.vue', () => ({
    default: {
        props: ['label', 'line', 'copy'],
        emits: ['navigate'],
        template: `<article :data-label="label" :data-copy="copy">
            <slot />
            <button class="nav" @click="$emit('navigate', line)">nav</button>
        </article>`,
    },
}));

function hydration(): Extract<FeedItem, { kind: 'model' }> {
    return { count: 1500, kind: 'model', line: 7, model: 'App\\Models\\User' };
}

it('names the model class and how often it was hydrated', () => {
    const { container } = render(ModelCard, { props: { entry: hydration() } });

    expect(
        container.querySelector('[data-label="Model"] p')?.textContent?.trim(),
    ).toBe('App\\Models\\User hydrated 1500×');
});

it('hands Card a copy string naming the model and its count', () => {
    const { container } = render(ModelCard, { props: { entry: hydration() } });

    expect(
        container
            .querySelector('[data-label="Model"]')
            ?.getAttribute('data-copy'),
    ).toBe('App\\Models\\User hydrated 1500×');
});

it('re-emits navigate with the entry line', async () => {
    const { emitted } = render(ModelCard, { props: { entry: hydration() } });

    await fireEvent.click(screen.getByText('nav'));

    expect(emitted().navigate).toEqual([[7]]);
});
