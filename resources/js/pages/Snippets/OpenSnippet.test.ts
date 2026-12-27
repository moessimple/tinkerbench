import { fireEvent, render, screen } from '@testing-library/vue';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, reactive, ref } from 'vue';
import type { FeedItem, SnippetDebugPayload } from '@/types';

let capturedPost: {
    url: string;
    onSuccess: (data: {
        debug?: SnippetDebugPayload | null;
        output: string;
    }) => void;
    onError: (errors: Record<string, string>) => void;
    onHttpException: (response: { status: number }) => void;
} | null = null;
let capturedTitle: string | undefined;

// Kept as the single object identity useHttp() returns, so v-model writes in the
// component and reads in this test observe the same reactive state.
const httpState = reactive({
    code: '',
    enabled_watchers: [] as string[],
    processing: false,
    post: (
        url: string,
        options: {
            onSuccess: (data: {
                debug?: SnippetDebugPayload | null;
                output: string;
            }) => void;
            onError: (errors: Record<string, string>) => void;
            onHttpException: (response: { status: number }) => void;
        },
    ) => {
        capturedPost = {
            url,
            onSuccess: options.onSuccess,
            onError: options.onError,
            onHttpException: options.onHttpException,
        };
    },
});

const { revealLineSpy } = vi.hoisted(() => ({ revealLineSpy: vi.fn() }));

// <Head> reads a headManager singleton that only exists once createInertiaApp() has run,
// which never happens in a unit test; replace it with a fake that captures the title
// instead. useHttp is replaced with a controllable fake so the test can trigger onSuccess
// without a real network request.
vi.mock('@inertiajs/vue3', () => ({
    Head: (props: { title?: string }) => {
        capturedTitle = props.title;

        return null;
    },
    useHttp: (initial: { code: string; enabled_watchers: string[] }) => {
        httpState.code = initial.code;
        httpState.enabled_watchers = initial.enabled_watchers;

        return httpState;
    },
}));

// MonacoEditor has its own test (MonacoEditor.test.ts) proving it renders the editor,
// emits `change`, and exposes `revealLine`; here it's replaced with a plain textarea, and
// revealLine is a spy so this test can prove OpenSnippet.vue calls it.
vi.mock('@/components/MonacoEditor.vue', () => ({
    default: {
        props: ['initialValue'],
        emits: ['change'],
        methods: { revealLine: revealLineSpy },
        template: `
            <div>
                <textarea aria-label="Snippet code" :value="initialValue" @input="$emit('change', $event.target.value)" />
            </div>
        `,
    },
}));

// CommandPalette has its own test (CommandPalette.test.ts) proving switching/creating/
// renaming/deleting/its own global Ctrl+P shortcut; replaced here so this test stays
// focused on OpenSnippet.vue's own responsibilities.
vi.mock('@/components/CommandPalette.vue', () => ({
    default: {
        props: ['currentProject', 'currentSnippet'],
        template: '<div />',
    },
}));

// OutputFeed has its own test (OutputFeed.test.ts) proving per-kind card rendering, the kind
// filter, the slowest sort, and its navigate re-emit; stubbed here to a shell that exposes each
// entry's kind (and an output entry's text), the filter and sort props, and a navigate trigger,
// so this test only proves OpenSnippet.vue's feed assembly and its filter/sort/navigate wiring.
vi.mock('@/components/OutputFeed.vue', () => ({
    default: {
        props: ['items', 'filter', 'sort'],
        emits: ['navigate'],
        template: `
            <div data-testid="feed" :data-filter="filter" :data-sort="sort">
                <div v-for="(item, i) in items" :key="i" :data-kind="item.kind">
                    <template v-if="item.kind === 'output'">{{ item.text }}</template>
                    <template v-else>{{ item.kind }}</template>
                </div>
                <button type="button" data-testid="feed-nav" @click="$emit('navigate', 42)">nav</button>
            </div>
        `,
    },
}));

// RunSummary has its own test (RunSummary.test.ts) proving the run time and the memory figure;
// stubbed to a shell exposing the snapshot it was given, so this test only proves OpenSnippet.vue
// hands it the finished run.
vi.mock('@/components/RunSummary.vue', () => ({
    default: {
        props: ['debug'],
        template: `<span data-testid="run-summary">{{ debug.run_duration_str }}</span>`,
    },
}));

// RunTimeline has its own test (RunTimeline.test.ts) proving the measures, their shares, and the
// bars; stubbed the same way, so this test only proves the Timeline tab shows it for the run.
vi.mock('@/components/RunTimeline.vue', () => ({
    default: {
        props: ['debug', 'unmeasured'],
        template: `<span data-testid="run-timeline" :data-unmeasured="unmeasured.join(',')">{{ debug.run_duration_str }}</span>`,
    },
}));

// useTheme has its own test (useTheme.test.ts) proving system-preference fallback,
// persistence, and the dark-class toggle; replaced here so this test only proves
// OpenSnippet.vue's toggle button reads/calls it correctly.
const mockTheme = ref<'light' | 'dark'>('dark');
const toggleTheme = vi.fn(() => {
    mockTheme.value = mockTheme.value === 'dark' ? 'light' : 'dark';
});

vi.mock('@/composables/useTheme', () => ({
    useTheme: () => ({ theme: mockTheme, toggleTheme }),
}));

const { default: OpenSnippet } = await import('./OpenSnippet.vue');
const props = {
    content: "echo 'hello world';",
    currentProject: 'my-project',
    laravelVersion: '13.0.0',
    phpVersion: '8.5.0',
    snippetName: 'scratch',
};

function payload(
    overrides: Partial<SnippetDebugPayload> = {},
): SnippetDebugPayload {
    return {
        application_duration_ms: 1,
        application_duration_str: '1.00 ms',
        boot_duration_ms: 1,
        boot_duration_str: '1.00 ms',
        code_duration_ms: 1,
        code_duration_str: '1.00 ms',
        duplicate_query_count: 0,
        http_duration_ms: 0,
        http_duration_str: '0 μs',
        http_request_count: 0,
        items: [],
        peak_memory_str: '1.00 MB',
        query_count: 0,
        query_duration_ms: 0,
        query_duration_str: '0 μs',
        run_duration_ms: 2,
        run_duration_str: '2.00 ms',
        ...overrides,
    };
}

beforeEach(() => {
    capturedPost = null;
    mockTheme.value = 'dark';
    toggleTheme.mockClear();
    revealLineSpy.mockClear();
    localStorage.clear();
});

afterEach(() => {
    vi.useRealTimers();
});

it('sets the page title to the project and snippet name', () => {
    render(OpenSnippet, { props });

    expect(capturedTitle).toBe('my-project / scratch');
});

it('shows the project and snippet name as the page heading', () => {
    render(OpenSnippet, { props });

    screen.getByRole('heading', { name: 'my-project / scratch' });
});

it('marks the editor and output as the main content', () => {
    render(OpenSnippet, { props });

    const main = screen.getByRole('main');

    expect(
        main.contains(screen.getByRole('button', { name: 'Run snippet' })),
    ).toBe(true);
});

it('shows the running PHP and Laravel version', () => {
    render(OpenSnippet, { props });

    screen.getByText('PHP 8.5.0 · Laravel 13.0.0');
});

it('shows only the PHP version when the Laravel version is unknown', () => {
    const unknownProps = { ...props, laravelVersion: 'unknown' };
    render(OpenSnippet, { props: unknownProps });

    screen.getByText('PHP 8.5.0');
    expect(screen.queryByText(/Laravel/)).toBeNull();
});

it('hides the optional watchers menu for a non-Laravel target', () => {
    const unknownProps = { ...props, laravelVersion: 'unknown' };
    render(OpenSnippet, { props: unknownProps });

    expect(screen.queryByRole('button', { name: 'Watchers' })).toBeNull();
});

it('never offers query, log, or n+1 filters for a non-Laravel target, even with matching items', async () => {
    const unknownProps = { ...props, laravelVersion: 'unknown' };
    render(OpenSnippet, { props: unknownProps });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({
            items: [
                { html: '<i>x</i>', kind: 'dump', line: 1, text: 'x' },
                {
                    frames: [],
                    kind: 'exception',
                    line: 1,
                    message: 'boom',
                    type: 'RuntimeException',
                },
            ],
        }),
    });

    await screen.findByRole('tab', { name: 'Dumps 1' });
    screen.getByRole('tab', { name: 'Exceptions 1' });
    expect(screen.queryByRole('tab', { name: /queries/i })).toBeNull();
    expect(screen.queryByRole('tab', { name: /logs/i })).toBeNull();
    expect(screen.queryByRole('tab', { name: /n\+1/i })).toBeNull();
});

it('renders the project and snippet name in the output bar as a fallback for the hidden heading', () => {
    render(OpenSnippet, { props });

    const bar = screen.getByText('PHP 8.5.0 · Laravel 13.0.0').closest('div');

    expect(bar?.textContent).toContain('my-project');
    expect(bar?.textContent).toContain('scratch');
});

it('surfaces the keyboard shortcuts as a visible legend, not only on hover', () => {
    render(OpenSnippet, { props });

    const legend = screen
        .getByText('Run snippet', { exact: false })
        .closest('p');

    expect(legend?.textContent).toContain('⌘Enter');
    expect(legend?.textContent).toContain('⌘P');
    expect(legend?.textContent).toContain('Search snippets & projects');
});

it('pre-fills the editor with the snippet content from its props', () => {
    render(OpenSnippet, { props });

    const editor = screen.getByLabelText('Snippet code') as HTMLTextAreaElement;
    expect(editor.value).toBe("echo 'hello world';");
});

it('sends the entered code to the run endpoint', async () => {
    render(OpenSnippet, { props });

    await fireEvent.update(screen.getByLabelText('Snippet code'), "echo 'hi';");
    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));

    expect(capturedPost?.url).toBe(
        '/api/projects/my-project/snippets/executions',
    );
    expect(httpState.code).toBe("echo 'hi';");
});

it('shows the returned stdout in the feed', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: 'hi', debug: null });

    await screen.findByText('hi');
});

it('shows returned stdout as escaped text', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '<strong>hi</strong>', debug: null });

    await screen.findByText('<strong>hi</strong>');
});

it('shows a validation error message when the request fails', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onError({ code: 'The code field is required.' });

    await screen.findByText('The code field is required.');
});

it('shows a generic error message when the server request fails', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onHttpException({ status: 500 });

    await screen.findByText('Request failed (500).');
});

it('runs the snippet on Ctrl/Cmd+Enter from anywhere on the page', async () => {
    render(OpenSnippet, { props });
    await fireEvent.update(screen.getByLabelText('Snippet code'), "echo 'hi';");

    document.dispatchEvent(
        new KeyboardEvent('keydown', {
            key: 'Enter',
            metaKey: true,
            cancelable: true,
            bubbles: true,
        }),
    );
    await nextTick();

    expect(capturedPost?.url).toBe(
        '/api/projects/my-project/snippets/executions',
    );
    expect(httpState.code).toBe("echo 'hi';");
});

it('runs the snippet on Ctrl+Enter as well as Cmd+Enter', async () => {
    render(OpenSnippet, { props });
    await fireEvent.update(screen.getByLabelText('Snippet code'), "echo 'hi';");

    document.dispatchEvent(
        new KeyboardEvent('keydown', {
            key: 'Enter',
            ctrlKey: true,
            cancelable: true,
            bubbles: true,
        }),
    );
    await nextTick();

    expect(capturedPost?.url).toBe(
        '/api/projects/my-project/snippets/executions',
    );
});

it('ignores an auto-repeating Ctrl/Cmd+Enter so a held chord does not stack runs', async () => {
    render(OpenSnippet, { props });

    document.dispatchEvent(
        new KeyboardEvent('keydown', {
            key: 'Enter',
            metaKey: true,
            repeat: true,
            cancelable: true,
            bubbles: true,
        }),
    );
    await nextTick();

    expect(capturedPost).toBeNull();
});

it('ignores Ctrl/Cmd+Enter while a run is already in flight', async () => {
    httpState.processing = true;
    render(OpenSnippet, { props });

    document.dispatchEvent(
        new KeyboardEvent('keydown', {
            key: 'Enter',
            metaKey: true,
            cancelable: true,
            bubbles: true,
        }),
    );
    await nextTick();

    expect(capturedPost).toBeNull();
    httpState.processing = false;
});

it('shows the run shortcut in the button tooltip', () => {
    render(OpenSnippet, { props });

    const button = screen.getByRole('button', { name: 'Run snippet' });

    expect(button.title).toBe('Run snippet (⌘Enter)');
});

it('disables the run button and shows a running label while processing', () => {
    httpState.processing = true;

    render(OpenSnippet, { props });

    const button = screen.getByRole('button', {
        name: 'Running…',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);

    httpState.processing = false;
});

it('shows the run summary of the finished run', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({ run_duration_str: '12.30 ms' }),
    });

    expect((await screen.findByTestId('run-summary')).textContent).toBe(
        '12.30 ms',
    );
});

it('shows the timeline of the finished run in place of the feed once the Timeline tab is picked', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({ run_duration_str: '12.30 ms' }),
    });
    await fireEvent.click(await screen.findByRole('tab', { name: 'Timeline' }));

    expect(screen.getByTestId('run-timeline').textContent).toBe('12.30 ms');
    expect(screen.queryByTestId('feed')).toBeNull();
});

it('lists the Timeline tab right after All', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });
    await screen.findByRole('tablist', { name: 'Output views' });

    expect(screen.getAllByRole('tab')[1].textContent?.trim()).toBe('Timeline');
});

it('moves to the next output tab with the right arrow key', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });
    await fireEvent.keyDown(await screen.findByRole('tab', { name: /^All/ }), {
        key: 'ArrowRight',
    });

    const timeline = screen.getByRole('tab', { name: 'Timeline' });
    expect(timeline.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(timeline);
});

it('wraps to the last output tab with the left arrow key on the first one', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });
    await fireEvent.keyDown(await screen.findByRole('tab', { name: /^All/ }), {
        key: 'ArrowLeft',
    });

    const tabs = screen.getAllByRole('tab');
    expect(tabs[tabs.length - 1].getAttribute('aria-selected')).toBe('true');
});

it('jumps to the last output tab with End', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });
    await fireEvent.keyDown(await screen.findByRole('tab', { name: /^All/ }), {
        key: 'End',
    });

    const tabs = screen.getAllByRole('tab');
    expect(tabs[tabs.length - 1].getAttribute('aria-selected')).toBe('true');
});

it('jumps to the first output tab with Home', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });
    await fireEvent.click(await screen.findByRole('tab', { name: 'Timeline' }));
    await fireEvent.keyDown(screen.getByRole('tab', { name: 'Timeline' }), {
        key: 'Home',
    });

    expect(
        screen.getByRole('tab', { name: /^All/ }).getAttribute('aria-selected'),
    ).toBe('true');
});

it('keeps the selected output tab on keys other than the arrows, Home, and End', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });
    await fireEvent.keyDown(await screen.findByRole('tab', { name: /^All/ }), {
        key: 'a',
    });

    expect(
        screen.getByRole('tab', { name: /^All/ }).getAttribute('aria-selected'),
    ).toBe('true');
});

it.each(['metaKey', 'ctrlKey', 'altKey', 'shiftKey'])(
    'leaves an arrow key pressed with %s to the browser and the system',
    async (modifier) => {
        render(OpenSnippet, { props });

        await fireEvent.click(
            screen.getByRole('button', { name: 'Run snippet' }),
        );
        capturedPost?.onSuccess({ output: '', debug: payload() });
        const all = await screen.findByRole('tab', { name: /^All/ });
        const event = new KeyboardEvent('keydown', {
            key: 'ArrowRight',
            [modifier]: true,
            bubbles: true,
            cancelable: true,
        });
        await fireEvent(all, event);

        expect(event.defaultPrevented).toBe(false);
        expect(all.getAttribute('aria-selected')).toBe('true');
    },
);

it('wraps to the first output tab with the right arrow key on the last one', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });
    await fireEvent.click(await screen.findByRole('tab', { name: 'Timeline' }));
    await fireEvent.keyDown(screen.getByRole('tab', { name: 'Timeline' }), {
        key: 'ArrowRight',
    });

    expect(
        screen.getByRole('tab', { name: /^All/ }).getAttribute('aria-selected'),
    ).toBe('true');
});

it('keeps only the selected output tab in the tab order', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });
    await screen.findByRole('tablist', { name: 'Output views' });

    expect(
        screen.getAllByRole('tab').map((tab) => tab.getAttribute('tabindex')),
    ).toEqual(['0', '-1']);
});

it('labels the output panel with the selected tab', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });
    await fireEvent.click(await screen.findByRole('tab', { name: 'Timeline' }));

    screen.getByRole('tabpanel', { name: 'Timeline' });
});

it('tells the timeline which timed watchers were off for the run', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Watchers' }));
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Queries' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });
    await fireEvent.click(await screen.findByRole('tab', { name: 'Timeline' }));

    expect(
        screen.getByTestId('run-timeline').getAttribute('data-unmeasured'),
    ).toBe('query');
});

it('tells the timeline nothing was measured for a non-Laravel target', async () => {
    render(OpenSnippet, { props: { ...props, laravelVersion: 'unknown' } });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });
    await fireEvent.click(await screen.findByRole('tab', { name: 'Timeline' }));

    expect(
        screen.getByTestId('run-timeline').getAttribute('data-unmeasured'),
    ).toBe('query,http_client');
});

it('confirms a finished run that produced nothing with a no-output note', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });

    await screen.findByText(/no output\. return a value or call dump\(\)/i);
});

it('shows no no-output note before the first run', () => {
    render(OpenSnippet, { props });

    expect(screen.queryByText(/no output/i)).toBeNull();
});

it('guides the user to run the snippet before the first run', () => {
    render(OpenSnippet, { props });

    const region = screen.getByRole('region', { name: 'Snippet output' });

    expect(region.textContent).toContain('Run the snippet to see');
    expect(region.textContent).toContain('⌘Enter');
});

it('replaces the run hint with the feed once a run has finished', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: 'hi', debug: null });

    await screen.findByText('hi');
    expect(
        screen.queryByText('Run the snippet to see', { exact: false }),
    ).toBeNull();
});

it('keeps the run hint hidden while a re-run clears the previous output', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: 'first', debug: null });
    await screen.findByText('first');

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));

    expect(
        screen.queryByText('Run the snippet to see', { exact: false }),
    ).toBeNull();
});

it('restores the run hint after the output is cleared', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: 'hi', debug: null });
    await screen.findByText('hi');

    await fireEvent.click(screen.getByRole('button', { name: 'Clear output' }));

    screen.getByText('Run the snippet to see', { exact: false });
});

it('labels each filter tab with its live entry count', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({
            items: [
                {
                    connection: 'sqlite',
                    duplicate: false,
                    duration_ms: 4,
                    duration_str: '4.00 ms',
                    kind: 'query',
                    line: null,
                    slow: false,
                    sql: 'select 1',
                },
                {
                    connection: 'sqlite',
                    duplicate: true,
                    duration_ms: 4,
                    duration_str: '4.00 ms',
                    kind: 'query',
                    line: null,
                    slow: false,
                    sql: 'select 1',
                },
                { html: '<i>x</i>', kind: 'dump', line: 1, text: 'x' },
            ],
        }),
    });

    await screen.findByRole('tab', { name: 'All 3' });
    screen.getByRole('tab', { name: 'Queries 2' });
    screen.getByRole('tab', { name: 'Dumps 1' });
    expect(screen.queryByRole('tab', { name: /logs/i })).toBeNull();
});

it('counts the raw stdout Output card in the All tab total', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: 'printed line',
        debug: payload({
            items: [{ html: '<i>x</i>', kind: 'dump', line: 1, text: 'x' }],
        }),
    });

    await screen.findByRole('tab', { name: 'All 2' });
    screen.getByRole('tab', { name: 'Dumps 1' });
});

it('counts a result entry under All but gives it no facet tab of its own', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({
            items: [
                { html: '<i>x</i>', kind: 'dump', line: 1, text: 'x' },
                { html: '<i>the value</i>', kind: 'result', text: 'the value' },
            ],
        }),
    });

    await screen.findByRole('tab', { name: 'All 2' });
    expect(screen.queryByRole('tab', { name: /result/i })).toBeNull();
});

it('sends every default-on watcher by default', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));

    expect(httpState.enabled_watchers).toEqual([
        'dump',
        'query',
        'log',
        'n_plus_one',
        'model',
        'http_client',
    ]);
});

it('sends the view watcher once it is toggled on', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Watchers' }));
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Views' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));

    expect(httpState.enabled_watchers).toContain('view');
});

it('shows a Views facet tab only when the run produced a view item', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({
            items: [
                {
                    data_html: '<i>x: 1</i>',
                    data_text: 'x: 1',
                    kind: 'view',
                    line: null,
                    path: '/x.blade.php',
                },
            ],
        }),
    });

    await screen.findByRole('tab', { name: 'Views 1' });
});

it('tells the feed which kind to show when a filter tab is selected', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({
            items: [
                {
                    connection: 'sqlite',
                    duplicate: false,
                    duration_ms: 4,
                    duration_str: '4.00 ms',
                    kind: 'query',
                    line: null,
                    slow: false,
                    sql: 'select 1',
                },
                { html: '<i>x</i>', kind: 'dump', line: 1, text: 'x' },
            ],
        }),
    });

    const feed = await screen.findByTestId('feed');
    expect(feed.getAttribute('data-filter')).toBe('all');

    await fireEvent.click(screen.getByRole('tab', { name: 'Queries 1' }));
    expect(feed.getAttribute('data-filter')).toBe('query');

    await fireEvent.click(screen.getByRole('tab', { name: 'All 2' }));
    expect(feed.getAttribute('data-filter')).toBe('all');
});

it('gives N+1 findings their own facet tab counted by finding, not by query', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({
            items: [
                {
                    count: 8,
                    kind: 'n_plus_one',
                    line: 4,
                    model: 'App\\Models\\User',
                    relation: 'posts',
                },
                {
                    count: 3,
                    kind: 'n_plus_one',
                    line: 7,
                    model: 'App\\Models\\User',
                    relation: 'roles',
                },
            ],
        }),
    });

    await screen.findByRole('tab', { name: 'N+1 2' });
    screen.getByRole('tab', { name: 'All 2' });
});

it('filters the feed to N+1 findings when the N+1 tab is selected', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({
            items: [
                { html: '<i>x</i>', kind: 'dump', line: 1, text: 'x' },
                {
                    count: 8,
                    kind: 'n_plus_one',
                    line: 4,
                    model: 'App\\Models\\User',
                    relation: 'posts',
                },
            ],
        }),
    });

    const feed = await screen.findByTestId('feed');

    await fireEvent.click(screen.getByRole('tab', { name: 'N+1 1' }));
    expect(feed.getAttribute('data-filter')).toBe('n_plus_one');
});

it('offers the query sort control only while the queries facet is active', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({
            items: [
                {
                    connection: 'sqlite',
                    duplicate: false,
                    duration_ms: 4,
                    duration_str: '4.00 ms',
                    kind: 'query',
                    line: null,
                    slow: false,
                    sql: 'select 1',
                },
            ],
        }),
    });

    await screen.findByRole('tab', { name: 'All 1' });
    expect(screen.queryByRole('button', { name: 'Slowest' })).toBeNull();

    await fireEvent.click(screen.getByRole('tab', { name: 'Queries 1' }));
    screen.getByRole('button', { name: 'Slowest' });

    await fireEvent.click(screen.getByRole('tab', { name: 'All 1' }));
    expect(screen.queryByRole('button', { name: 'Slowest' })).toBeNull();
});

function queryItem(sql: string, duplicate: boolean): FeedItem {
    return {
        connection: 'sqlite',
        duplicate,
        duration_ms: 2,
        duration_str: '2.00 ms',
        kind: 'query',
        line: null,
        slow: false,
        sql,
    };
}

it('sums up the queries and their duplicates above the queries facet', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({
            duplicate_query_count: 1,
            items: [queryItem('select 1', false), queryItem('select 1', true)],
            query_count: 2,
            query_duration_str: '4.00 ms',
        }),
    });
    await fireEvent.click(
        await screen.findByRole('tab', { name: 'Queries 2' }),
    );

    screen.getByText('2 queries, 1 duplicate · 4.00 ms');
});

it('leaves the duplicates out of the query summary when there are none', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({
            items: [queryItem('select 1', false)],
            query_count: 1,
            query_duration_str: '2.00 ms',
        }),
    });
    await fireEvent.click(
        await screen.findByRole('tab', { name: 'Queries 1' }),
    );

    screen.getByText('1 query · 2.00 ms');
});

function modelItem(model: string, count: number): FeedItem {
    return { count, kind: 'model', line: null, model };
}

it('sums up the hydrated models and their classes above the models facet', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({
            items: [
                modelItem('App\\Models\\User', 50),
                modelItem('App\\Models\\Post', 12),
            ],
        }),
    });
    await fireEvent.click(await screen.findByRole('tab', { name: 'Models 2' }));

    screen.getByText('62 models hydrated · 2 classes');
});

it('uses the singular in the model summary for a single hydrated model', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({ items: [modelItem('App\\Models\\User', 1)] }),
    });
    await fireEvent.click(await screen.findByRole('tab', { name: 'Models 1' }));

    screen.getByText('1 model hydrated · 1 class');
});

it('tells the feed to sort queries by duration when slowest is picked', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({
            items: [
                {
                    connection: 'sqlite',
                    duplicate: false,
                    duration_ms: 4,
                    duration_str: '4.00 ms',
                    kind: 'query',
                    line: null,
                    slow: false,
                    sql: 'select 1',
                },
            ],
        }),
    });

    await fireEvent.click(
        await screen.findByRole('tab', { name: 'Queries 1' }),
    );
    const feed = screen.getByTestId('feed');
    expect(feed.getAttribute('data-sort')).toBe('recent');

    await fireEvent.click(screen.getByRole('button', { name: 'Slowest' }));
    expect(feed.getAttribute('data-sort')).toBe('slowest');

    await fireEvent.click(screen.getByRole('tab', { name: 'All 1' }));
    expect(feed.getAttribute('data-sort')).toBe('recent');
});

it('keeps the active tab when the output is cleared', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });
    await fireEvent.click(await screen.findByRole('tab', { name: 'Timeline' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Clear output' }));

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });

    const timelineTab = await screen.findByRole('tab', { name: 'Timeline' });
    expect(timelineTab.getAttribute('aria-selected')).toBe('true');
});

function queryRun(): SnippetDebugPayload {
    return payload({
        items: [queryItem('select 1', false)],
        query_count: 1,
        query_duration_str: '2.00 ms',
    });
}

it('keeps the active tab for the next run when that run has it too', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: queryRun() });
    await fireEvent.click(
        await screen.findByRole('tab', { name: 'Queries 1' }),
    );

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: queryRun() });

    const queriesTab = await screen.findByRole('tab', { name: 'Queries 1' });
    expect(queriesTab.getAttribute('aria-selected')).toBe('true');
});

it('opens the first run after a reload on the tab last seen for the project', async () => {
    const first = render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });
    await fireEvent.click(await screen.findByRole('tab', { name: 'Timeline' }));
    first.unmount();

    render(OpenSnippet, { props });
    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });

    const timelineTab = await screen.findByRole('tab', { name: 'Timeline' });
    expect(timelineTab.getAttribute('aria-selected')).toBe('true');
});

it('remembers the last seen tab per project', async () => {
    const first = render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });
    await fireEvent.click(await screen.findByRole('tab', { name: 'Timeline' }));
    first.unmount();

    render(OpenSnippet, {
        props: { ...props, currentProject: 'other-project' },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });

    const allTab = await screen.findByRole('tab', { name: 'All 0' });
    expect(allTab.getAttribute('aria-selected')).toBe('true');
});

it('falls back to All when the next run has no tab for the active one', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({
            items: [
                {
                    connection: 'sqlite',
                    duplicate: false,
                    duration_ms: 4,
                    duration_str: '4.00 ms',
                    kind: 'query',
                    line: null,
                    slow: false,
                    sql: 'select 1',
                },
            ],
        }),
    });
    await fireEvent.click(
        await screen.findByRole('tab', { name: 'Queries 1' }),
    );

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: '', debug: payload() });

    const allTab = await screen.findByRole('tab', { name: 'All 0' });
    expect(allTab.getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('tab', { name: /queries/i })).toBeNull();
});

it('reveals the line in the editor when the feed emits navigate', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: 'hi', debug: null });

    await fireEvent.click(screen.getByTestId('feed-nav'));

    expect(revealLineSpy).toHaveBeenCalledWith(42);
});

it('saves edited content 500ms after the last change', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ ok: true }),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();
    render(OpenSnippet, { props });

    await fireEvent.update(
        screen.getByLabelText('Snippet code'),
        "echo 'edited';",
    );
    expect(fetchMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(500);

    expect(fetchMock).toHaveBeenCalledWith(
        '/api/projects/my-project/snippets/scratch',
        expect.objectContaining({
            method: 'PUT',
            body: JSON.stringify({ content: "echo 'edited';" }),
        }),
    );
});

it('collapses rapid edits into a single save of the latest content', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ ok: true }),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();
    render(OpenSnippet, { props });
    const editor = screen.getByLabelText('Snippet code');

    await fireEvent.update(editor, "echo 'first';");
    await vi.advanceTimersByTimeAsync(200);
    await fireEvent.update(editor, "echo 'second';");
    await vi.advanceTimersByTimeAsync(500);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
        '/api/projects/my-project/snippets/scratch',
        expect.objectContaining({
            body: JSON.stringify({ content: "echo 'second';" }),
        }),
    );
});

it('shows a message and does not clear the editor when a save fails with an error status', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 500 });
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();
    render(OpenSnippet, { props });

    await fireEvent.update(
        screen.getByLabelText('Snippet code'),
        "echo 'edited';",
    );
    await vi.advanceTimersByTimeAsync(500);

    await vi.waitFor(() => screen.getByText('Unable to save changes (500).'));
});

it('clears the save-failed message once a later save succeeds', async () => {
    const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, status: 500 })
        .mockResolvedValueOnce({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();
    render(OpenSnippet, { props });
    const editor = screen.getByLabelText('Snippet code');

    await fireEvent.update(editor, "echo 'first';");
    await vi.advanceTimersByTimeAsync(500);
    await vi.waitFor(() => screen.getByText('Unable to save changes (500).'));

    await fireEvent.update(editor, "echo 'second';");
    await vi.advanceTimersByTimeAsync(500);

    await vi.waitFor(() =>
        expect(screen.queryByText('Unable to save changes (500).')).toBeNull(),
    );
});

it('still saves later edits after an earlier save is rejected by a network failure', async () => {
    const fetchMock = vi
        .fn()
        .mockRejectedValueOnce(new Error('network down'))
        .mockResolvedValueOnce({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();
    render(OpenSnippet, { props });
    const editor = screen.getByLabelText('Snippet code');

    await fireEvent.update(editor, "echo 'first';");
    await vi.advanceTimersByTimeAsync(500);
    await fireEvent.update(editor, "echo 'second';");
    await vi.advanceTimersByTimeAsync(500);

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock).toHaveBeenLastCalledWith(
        '/api/projects/my-project/snippets/scratch',
        expect.objectContaining({
            body: JSON.stringify({ content: "echo 'second';" }),
        }),
    );
});

it('flushes a pending debounced save on unmount instead of dropping it', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();
    const rendered = render(OpenSnippet, { props });

    await fireEvent.update(
        screen.getByLabelText('Snippet code'),
        "echo 'edited';",
    );
    expect(fetchMock).not.toHaveBeenCalled();

    rendered.unmount();
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).toHaveBeenCalledWith(
        '/api/projects/my-project/snippets/scratch',
        expect.objectContaining({
            body: JSON.stringify({ content: "echo 'edited';" }),
        }),
    );
});

it('does not send a redundant save on unmount when no edit is pending', () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const rendered = render(OpenSnippet, { props });

    rendered.unmount();

    expect(fetchMock).not.toHaveBeenCalled();
});

it('flushes a pending debounced save with keepalive when the page is hidden', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();
    render(OpenSnippet, { props });

    await fireEvent.update(
        screen.getByLabelText('Snippet code'),
        "echo 'edited';",
    );
    expect(fetchMock).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).toHaveBeenCalledWith(
        '/api/projects/my-project/snippets/scratch',
        expect.objectContaining({
            method: 'PUT',
            keepalive: true,
            body: JSON.stringify({ content: "echo 'edited';" }),
        }),
    );

    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('does not save on page hide when no edit is pending', () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    render(OpenSnippet, { props });

    window.dispatchEvent(new Event('pagehide'));

    expect(fetchMock).not.toHaveBeenCalled();
});

it('does not re-save on unmount once the debounced save has already run', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ ok: true }),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();
    const rendered = render(OpenSnippet, { props });

    await fireEvent.update(
        screen.getByLabelText('Snippet code'),
        "echo 'edited';",
    );
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    rendered.unmount();
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('flushes the pending debounced save immediately on Ctrl/Cmd+S', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ ok: true }),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();
    render(OpenSnippet, { props });

    await fireEvent.update(
        screen.getByLabelText('Snippet code'),
        "echo 'edited';",
    );
    expect(fetchMock).not.toHaveBeenCalled();

    document.dispatchEvent(
        new KeyboardEvent('keydown', {
            key: 's',
            metaKey: true,
            cancelable: true,
            bubbles: true,
        }),
    );
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
        '/api/projects/my-project/snippets/scratch',
        expect.objectContaining({
            body: JSON.stringify({ content: "echo 'edited';" }),
        }),
    );

    await vi.advanceTimersByTimeAsync(500);

    expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('flushes the pending debounced save on Ctrl+S as well as Cmd+S', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ ok: true }),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();
    render(OpenSnippet, { props });

    await fireEvent.update(
        screen.getByLabelText('Snippet code'),
        "echo 'edited';",
    );

    document.dispatchEvent(
        new KeyboardEvent('keydown', {
            key: 's',
            ctrlKey: true,
            cancelable: true,
            bubbles: true,
        }),
    );
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('shows a generic message when a save is rejected without an Error', async () => {
    const fetchMock = vi.fn().mockRejectedValue('offline');
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();
    render(OpenSnippet, { props });

    await fireEvent.update(
        screen.getByLabelText('Snippet code'),
        "echo 'edited';",
    );
    await vi.advanceTimersByTimeAsync(500);

    await vi.waitFor(() => screen.getByText('Unable to save changes.'));
});

it('clears the feed output and any error message', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({ output: 'hi', debug: null });
    await screen.findByText('hi');

    await fireEvent.click(screen.getByRole('button', { name: 'Clear output' }));

    expect(screen.queryByText('hi')).toBeNull();
});

it('clears the run metrics strip when output is cleared', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(screen.getByRole('button', { name: 'Run snippet' }));
    capturedPost?.onSuccess({
        output: '',
        debug: payload({ run_duration_str: '9.90 ms' }),
    });
    await screen.findByText('9.90 ms');

    await fireEvent.click(screen.getByRole('button', { name: 'Clear output' }));

    expect(screen.queryByText('9.90 ms')).toBeNull();
});

it('hides the header and shows an exit-fullscreen button when maximized', async () => {
    render(OpenSnippet, { props });

    screen.getByText('tinkerbench');

    await fireEvent.click(
        screen.getByRole('button', { name: 'Toggle fullscreen' }),
    );

    expect(screen.queryByText('tinkerbench')).toBeNull();
    screen.getByRole('button', { name: 'Exit fullscreen' });

    await fireEvent.click(
        screen.getByRole('button', { name: 'Exit fullscreen' }),
    );

    screen.getByText('tinkerbench');
});

it('shows a button to switch to the light theme when dark is active', () => {
    render(OpenSnippet, { props });

    screen.getByRole('button', { name: 'Switch to light theme' });
});

it('shows a button to switch to the dark theme when light is active', () => {
    mockTheme.value = 'light';
    render(OpenSnippet, { props });

    screen.getByRole('button', { name: 'Switch to dark theme' });
});

it('toggles the theme when the theme button is clicked', async () => {
    render(OpenSnippet, { props });

    await fireEvent.click(
        screen.getByRole('button', { name: 'Switch to light theme' }),
    );

    expect(toggleTheme).toHaveBeenCalledOnce();
    screen.getByRole('button', { name: 'Switch to dark theme' });
});

it('prevents the native browser save dialog on Ctrl/Cmd+S', () => {
    render(OpenSnippet, { props });

    const event = new KeyboardEvent('keydown', {
        key: 's',
        metaKey: true,
        cancelable: true,
        bubbles: true,
    });
    const preventDefaultSpy = vi.spyOn(event, 'preventDefault');
    document.dispatchEvent(event);

    expect(preventDefaultSpy).toHaveBeenCalled();
});

it('removes the global Ctrl/Cmd+S listener when unmounted', () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const rendered = render(OpenSnippet, { props });

    rendered.unmount();

    const [, handler] =
        addSpy.mock.calls.find(([type]) => type === 'keydown') ?? [];
    expect(removeSpy).toHaveBeenCalledWith('keydown', handler, {
        capture: true,
    });
});
