<script setup lang="ts">
import { Head, useHttp } from '@inertiajs/vue3';
import {
    computed,
    nextTick,
    onBeforeUnmount,
    onMounted,
    ref,
    useTemplateRef,
    watch,
} from 'vue';
import RunSnippetController from '@/actions/App/Http/Controllers/RunSnippetController';
import UpdateSnippetContentController from '@/actions/App/Http/Controllers/UpdateSnippetContentController';
import CommandPalette from '@/components/CommandPalette.vue';
import { FACET_KINDS } from '@/components/feed/kinds';
import WatcherToggleMenu from '@/components/feed/WatcherToggleMenu.vue';
import MonacoEditor from '@/components/MonacoEditor.vue';
import OutputFeed from '@/components/OutputFeed.vue';
import RunSummary from '@/components/RunSummary.vue';
import RunTimeline from '@/components/RunTimeline.vue';
import { useTheme } from '@/composables/useTheme';
import { useWatcherToggles, WATCHERS } from '@/composables/useWatcherToggles';
import type { TimedKind } from '@/composables/useWatcherToggles';
import { xsrfHeader } from '@/lib/csrf';
import { buildFeed } from '@/lib/feed';
import type { FeedEntry, FeedFilter, FeedSort } from '@/lib/feed';
import { shortcuts } from '@/lib/shortcuts';
import type { FeedItem, SnippetDebugPayload } from '@/types';

const props = defineProps<{
    content: string;
    currentProject: string;
    laravelVersion: string;
    phpVersion: string;
    snippetName: string;
}>();

const runShortcut = shortcuts.find((shortcut) => shortcut.id === 'run')?.keys;
const pageTitle = computed(
    () => `${props.currentProject} / ${props.snippetName}`,
);

// A non-Laravel target reports its Laravel version as 'unknown': it runs the basic pipeline, which
// only ever produces dumps, return values, and exceptions.
const isLaravelTarget = computed(() => props.laravelVersion !== 'unknown');

// Show PHP alone rather than "· Laravel unknown" for a non-Laravel target.
const versionLabel = computed(() =>
    isLaravelTarget.value
        ? `PHP ${props.phpVersion} · Laravel ${props.laravelVersion}`
        : `PHP ${props.phpVersion}`,
);

const rawOutput = ref('');
const debug = ref<SnippetDebugPayload | null>(null);
const errorMessage = ref('');
// True from the first run onward, so the pre-run hint doesn't flash back each time run()
// clears the previous output before the next response arrives. Reset only by clearOutput().
const hasRun = ref(false);
const isMaximized = ref(false);
// Remembered per project across runs and reloads. A run whose feed has no tab for it falls back
// to All, see run().
const activeTabKey = `output-tab:${props.currentProject}`;
const activeTab = ref<FeedFilter | 'timeline'>(
    (localStorage.getItem(activeTabKey) as FeedFilter | 'timeline' | null) ??
        'all',
);
watch(activeTab, (tab) => localStorage.setItem(activeTabKey, tab));
const querySort = ref<FeedSort>('recent');
const editorRef = useTemplateRef<{ revealLine: (line: number) => void }>(
    'editor',
);

const { theme, toggleTheme } = useTheme();
const { isEnabled: isWatcherEnabled, toggle: toggleWatcher } =
    useWatcherToggles(props.currentProject);

const watcherToggleItems = computed(() =>
    WATCHERS.map(({ id, label }) => ({
        id,
        label,
        enabled: isWatcherEnabled(id),
    })),
);

const enabledWatchers = computed(() =>
    WATCHERS.filter((watcher) => isWatcherEnabled(watcher.id)).map(
        (watcher) => watcher.id,
    ),
);

// Fixed when a run starts, since the toggles can change before the next run. A non-Laravel target
// registers no watchers, so nothing is measured there either.
const unmeasuredKinds = ref<TimedKind[]>([]);

function kindsWithoutWatcher(): TimedKind[] {
    const kinds: TimedKind[] = ['query', 'http_client'];

    return isLaravelTarget.value
        ? kinds.filter((kind) => !enabledWatchers.value.includes(kind))
        : kinds;
}

// The basic pipeline never emits query/log/N+1 items, so a non-Laravel target's feed offers no
// tabs for them. A facet tab with no items for the current run is hidden too, whether that's
// because the pipeline never produces that kind or because this particular run just didn't. Only
// read once debug is set (see the tablist's v-if below), so kindCounts always reflects a real run.
const visibleFacetKinds = computed(() => {
    const supportedKinds = isLaravelTarget.value
        ? FACET_KINDS
        : FACET_KINDS.filter(
              (kind) => kind.kind === 'dump' || kind.kind === 'exception',
          );

    return supportedKinds.filter(
        (kind) => kindCounts.value[kind.kind as FeedItem['kind']] > 0,
    );
});

const feedFilters = computed<{ label: string; value: FeedFilter }[]>(() => [
    { label: 'All', value: 'all' },
    ...visibleFacetKinds.value.map((kind) => ({
        label: kind.facet,
        value: kind.kind as FeedFilter,
    })),
]);

const tabOrder = computed<(FeedFilter | 'timeline')[]>(() => {
    const [all, ...kinds] = feedFilters.value.map((filter) => filter.value);

    return [all, 'timeline', ...kinds];
});

const TAB_KEY_STEPS: Record<string, (index: number, last: number) => number> = {
    ArrowRight: (index, last) => (index === last ? 0 : index + 1),
    ArrowLeft: (index, last) => (index === 0 ? last : index - 1),
    Home: () => 0,
    End: (_index, last) => last,
};

function outputTabId(tab: FeedFilter | 'timeline'): string {
    return `output-tab-${tab}`;
}

async function onTabKeydown(event: KeyboardEvent): Promise<void> {
    const step = TAB_KEY_STEPS[event.key];
    const hasModifier =
        event.metaKey || event.ctrlKey || event.altKey || event.shiftKey;

    // A modified arrow belongs to the browser or macOS (window tiling, history, text selection).
    if (!step || hasModifier) {
        return;
    }

    event.preventDefault();
    const order = tabOrder.value;
    activeTab.value =
        order[step(order.indexOf(activeTab.value), order.length - 1)];
    await nextTick();
    document.getElementById(outputTabId(activeTab.value))?.focus();
}

const querySorts: { label: string; value: FeedSort }[] = [
    { label: 'Recent', value: 'recent' },
    { label: 'Slowest', value: 'slowest' },
];

const kindCounts = computed(() => {
    const counts = Object.fromEntries(
        FACET_KINDS.map((kind) => [kind.kind, 0]),
    ) as Record<FeedItem['kind'], number>;

    for (const item of debug.value?.items ?? []) {
        if (item.kind in counts) {
            counts[item.kind] += 1;
        }
    }

    return counts;
});

const feedEntries = computed<FeedEntry[]>(() =>
    buildFeed(debug.value ?? { items: [] }, rawOutput.value),
);

// The "all" tab counts what the feed actually renders, so it includes the synthetic Output entry
// that buildFeed appends for raw stdout; per-kind tabs count only their captured items.
function filterCount(filter: FeedFilter): number {
    return filter === 'all'
        ? feedEntries.value.length
        : kindCounts.value[filter];
}

function querySummary(debug: SnippetDebugPayload): string {
    const counts = [
        `${debug.query_count} ${debug.query_count === 1 ? 'query' : 'queries'}`,
    ];

    if (debug.duplicate_query_count > 0) {
        counts.push(`${debug.duplicate_query_count} duplicate`);
    }

    return `${counts.join(', ')} · ${debug.query_duration_str}`;
}

function modelSummary(debug: SnippetDebugPayload): string {
    const models = debug.items.filter((item) => item.kind === 'model');
    const hydrated = models.reduce((sum, item) => sum + item.count, 0);

    return [
        `${hydrated} ${hydrated === 1 ? 'model' : 'models'} hydrated`,
        `${models.length} ${models.length === 1 ? 'class' : 'classes'}`,
    ].join(' · ');
}

// A finished run whose feed is empty: distinct from the pre-run state (debug is still null there),
// so the panel can confirm the run instead of looking like the button did nothing.
const ranWithoutOutput = computed(
    () => debug.value !== null && feedEntries.value.length === 0,
);

const http = useHttp<
    { code: string; enabled_watchers: string[] },
    { debug: SnippetDebugPayload | null; output: string }
>({
    code: props.content,
    enabled_watchers: [],
});

const saveError = ref('');

let saveTimer: ReturnType<typeof window.setTimeout> | undefined;
let pendingSave = Promise.resolve();

function persistSnippet(content: string, keepalive = false): Promise<void> {
    return fetch(
        UpdateSnippetContentController.url([
            props.currentProject,
            props.snippetName,
        ]),
        {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', ...xsrfHeader() },
            body: JSON.stringify({ content }),
            keepalive,
        },
    ).then((response) => {
        if (!response.ok) {
            throw new Error(`Unable to save changes (${response.status}).`);
        }
    });
}

function queueSnippetSave(content: string): void {
    // Recover from a prior rejection here, not by handling it where pendingSave is read,
    // so one failed save can't permanently block every save queued after it.
    pendingSave = pendingSave
        .catch(() => undefined)
        .then(() => persistSnippet(content));

    pendingSave.then(
        () => (saveError.value = ''),
        (error: unknown) =>
            (saveError.value =
                error instanceof Error
                    ? error.message
                    : 'Unable to save changes.'),
    );
}

function onEditorChange(content: string): void {
    http.code = content;
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
        // Clear the handle once the debounce fires so onBeforeUnmount's `saveTimer !== undefined`
        // check means "a save is still pending", not "the editor was touched at some point" (which
        // would re-send an already-persisted save on every navigation away).
        saveTimer = undefined;
        queueSnippetSave(content);
    }, 500);
}

function flushSave(): void {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
    queueSnippetSave(http.code);
}

// A hard reload, tab close, or external navigation tears the page down before the debounce fires
// and before onBeforeUnmount's Vue-navigation flush runs. keepalive lets this last save outlive
// the document. Guarded on saveTimer so it only fires while an edit is still unpersisted.
function flushSaveOnPageHide(): void {
    if (saveTimer === undefined) {
        return;
    }

    window.clearTimeout(saveTimer);
    saveTimer = undefined;
    void persistSnippet(http.code, true);
}

onBeforeUnmount(() => {
    if (saveTimer !== undefined) {
        flushSave();
    }
});

onMounted(() => window.addEventListener('pagehide', flushSaveOnPageHide));
onBeforeUnmount(() =>
    window.removeEventListener('pagehide', flushSaveOnPageHide),
);

function onGlobalKeydown(event: KeyboardEvent): void {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        flushSave();
    }

    // Bound on window, like Cmd/Ctrl+P, so it runs the snippet from anywhere on the page,
    // not just while the editor has focus. event.repeat guards against a held chord
    // stacking requests.
    if (
        (event.metaKey || event.ctrlKey) &&
        event.key === 'Enter' &&
        !event.repeat
    ) {
        event.preventDefault();
        run();
    }
}

onMounted(() =>
    window.addEventListener('keydown', onGlobalKeydown, { capture: true }),
);
onBeforeUnmount(() =>
    window.removeEventListener('keydown', onGlobalKeydown, { capture: true }),
);

function run(): void {
    // useHttp starts each request without cancelling one already in flight, so a second
    // Cmd/Ctrl+Enter before the first run returns would race two runs and let the slower
    // response overwrite the newer one. The Run button is already disabled while processing;
    // this guards the keyboard path too.
    if (http.processing) {
        return;
    }

    errorMessage.value = '';
    rawOutput.value = '';
    debug.value = null;
    hasRun.value = true;
    http.enabled_watchers = enabledWatchers.value;
    unmeasuredKinds.value = kindsWithoutWatcher();

    http.post(RunSnippetController.url(props.currentProject), {
        onSuccess: (data) => {
            rawOutput.value = data.output;
            debug.value = data.debug;

            if (
                activeTab.value !== 'timeline' &&
                !feedFilters.value.some(
                    (filter) => filter.value === activeTab.value,
                )
            ) {
                activeTab.value = 'all';
            }
        },
        onError: (errors) => {
            errorMessage.value = Object.values(errors).join(' ');
        },
        onHttpException: (response) => {
            errorMessage.value = `Request failed (${response.status}).`;
        },
    });
}

function clearOutput(): void {
    rawOutput.value = '';
    debug.value = null;
    errorMessage.value = '';
    hasRun.value = false;
    querySort.value = 'recent';
}

function revealEditorLine(line: number): void {
    editorRef.value?.revealLine(line);
}

function toggleMaximize(): void {
    isMaximized.value = !isMaximized.value;
}
</script>

<template>
    <Head :title="pageTitle" />

    <div class="flex h-full flex-col bg-canvas text-fg">
        <div
            v-if="!isMaximized"
            class="mx-auto hidden w-full max-w-358 shrink-0 items-center justify-between gap-4 px-4 pt-4 pb-3 min-[900px]:flex"
        >
            <div class="flex min-w-0 items-center gap-2">
                <span
                    class="flex shrink-0 items-center gap-2 text-base font-semibold text-fg"
                >
                    <svg
                        viewBox="0 0 16 16"
                        width="16"
                        height="16"
                        aria-hidden="true"
                    >
                        <rect width="16" height="16" rx="2" fill="#f0c030" />
                        <path
                            d="M3.5 0v8M6.5 0v4M9.5 0v6M12.5 0v4"
                            stroke="#1a2228"
                            stroke-width="1.5"
                        />
                    </svg>
                    tinkerbench
                </span>
                <span class="text-muted/60" aria-hidden="true">/</span>
                <h1
                    class="min-w-0 truncate font-mono text-sm font-medium text-fg"
                    :title="pageTitle"
                >
                    {{ currentProject }}
                    <span class="text-muted">/</span>
                    {{ snippetName }}
                </h1>
            </div>
            <p
                class="flex shrink-0 flex-wrap items-center justify-end gap-x-4 gap-y-1 text-xs text-muted"
            >
                <span
                    v-for="shortcut in shortcuts"
                    :key="shortcut.id"
                    class="flex items-center gap-1.5"
                >
                    <kbd
                        class="rounded-sm border border-b-2 border-line bg-surface px-1.5 py-0.5 font-mono text-fg"
                        >{{ shortcut.keys }}</kbd
                    >
                    {{ shortcut.description }}
                </span>
            </p>
        </div>

        <main
            class="flex min-h-0 w-full flex-1"
            :class="
                isMaximized
                    ? 'fixed inset-0 z-30'
                    : 'mx-auto mb-6 max-w-358 rounded-md px-4'
            "
        >
            <div
                class="flex w-full flex-col overflow-hidden bg-surface min-[900px]:flex-row"
                :class="{ 'rounded-md border border-line': !isMaximized }"
            >
                <div
                    class="flex min-h-0 min-w-0 flex-3 border-b border-line min-[900px]:border-r min-[900px]:border-b-0"
                >
                    <div
                        class="flex w-12 shrink-0 flex-col items-center border-r border-line py-3"
                    >
                        <div class="flex flex-col items-center gap-1">
                            <button
                                type="button"
                                :title="
                                    http.processing
                                        ? 'Running…'
                                        : `Run snippet (${runShortcut})`
                                "
                                :aria-label="
                                    http.processing ? 'Running…' : 'Run snippet'
                                "
                                :disabled="http.processing"
                                class="flex h-8 w-8 items-center justify-center rounded-md text-fg hover:bg-line/50 disabled:opacity-50"
                                @click="run"
                            >
                                <svg
                                    viewBox="0 0 16 16"
                                    width="16"
                                    height="16"
                                    fill="currentColor"
                                    aria-hidden="true"
                                >
                                    <path
                                        d="M3 2.5a.5.5 0 0 1 .77-.42l9 5.5a.5.5 0 0 1 0 .84l-9 5.5A.5.5 0 0 1 3 13.5v-11Z"
                                    />
                                </svg>
                            </button>
                            <button
                                type="button"
                                title="Clear output"
                                aria-label="Clear output"
                                class="flex h-8 w-8 items-center justify-center rounded text-muted hover:bg-line/30 hover:text-fg"
                                @click="clearOutput"
                            >
                                <svg
                                    viewBox="0 0 16 16"
                                    width="16"
                                    height="16"
                                    fill="currentColor"
                                    aria-hidden="true"
                                >
                                    <path
                                        fill-rule="evenodd"
                                        d="M4 1.75V3H1.75a.75.75 0 0 0 0 1.5h.6l.63 9.44A2 2 0 0 0 4.98 16h6.04a2 2 0 0 0 1.99-1.86l.63-9.44h.6a.75.75 0 0 0 0-1.5H12V1.75A1.75 1.75 0 0 0 10.25 0h-4.5A1.75 1.75 0 0 0 4 1.75Zm1.5 0a.25.25 0 0 1 .25-.25h4.5a.25.25 0 0 1 .25.25V3h-5V1.75ZM4.5 4.5h7l-.62 9.32a.5.5 0 0 1-.5.43H5.62a.5.5 0 0 1-.5-.43L4.5 4.5Z"
                                    />
                                </svg>
                            </button>
                            <CommandPalette
                                :current-project="currentProject"
                                :current-snippet="snippetName"
                            />
                        </div>
                        <div
                            class="mt-auto flex w-full flex-col items-center gap-1 border-t border-line pt-2"
                        >
                            <button
                                type="button"
                                :title="
                                    isMaximized
                                        ? 'Exit fullscreen'
                                        : 'Toggle fullscreen'
                                "
                                :aria-label="
                                    isMaximized
                                        ? 'Exit fullscreen'
                                        : 'Toggle fullscreen'
                                "
                                :aria-pressed="isMaximized"
                                class="flex h-8 w-8 items-center justify-center rounded text-muted hover:bg-line/30 hover:text-fg"
                                @click="toggleMaximize"
                            >
                                <svg
                                    viewBox="0 0 16 16"
                                    width="16"
                                    height="16"
                                    fill="none"
                                    stroke="currentColor"
                                    stroke-width="1.5"
                                    stroke-linecap="round"
                                    aria-hidden="true"
                                >
                                    <path
                                        v-if="isMaximized"
                                        d="M6 2v4H2M10 14v-4h4M14 6h-4V2M2 10h4v4"
                                    />
                                    <path
                                        v-else
                                        d="M2 6V2h4M14 10v4h-4M10 2h4v4M2 10v4h4"
                                    />
                                </svg>
                            </button>
                            <button
                                type="button"
                                :title="
                                    theme === 'dark'
                                        ? 'Switch to light theme'
                                        : 'Switch to dark theme'
                                "
                                :aria-label="
                                    theme === 'dark'
                                        ? 'Switch to light theme'
                                        : 'Switch to dark theme'
                                "
                                class="flex h-8 w-8 items-center justify-center rounded text-muted hover:bg-line/30 hover:text-fg"
                                @click="toggleTheme"
                            >
                                <svg
                                    viewBox="0 0 16 16"
                                    width="16"
                                    height="16"
                                    fill="none"
                                    stroke="currentColor"
                                    stroke-width="1.5"
                                    stroke-linecap="round"
                                    stroke-linejoin="round"
                                    aria-hidden="true"
                                >
                                    <template v-if="theme === 'dark'">
                                        <circle cx="8" cy="8" r="3" />
                                        <path
                                            d="M8 1v2M8 13v2M1 8h2M13 8h2M3.05 3.05l1.41 1.41M11.54 11.54l1.41 1.41M3.05 12.95l1.41-1.41M11.54 4.46l1.41-1.41"
                                        />
                                    </template>
                                    <path
                                        v-else
                                        d="M13.5 9.5A6 6 0 1 1 6.5 2.5a5 5 0 0 0 7 7Z"
                                    />
                                </svg>
                            </button>
                        </div>
                    </div>
                    <div class="min-h-0 min-w-0 flex-1">
                        <MonacoEditor
                            ref="editor"
                            :initial-value="http.code"
                            :project="currentProject"
                            @change="onEditorChange"
                        />
                    </div>
                </div>

                <!--
                    Dump/result cards render Symfony VarDumper HTML verbatim, and its <pre class=sf-dump>
                    root carries an inline `position:relative; z-index:99999`. `isolate` keeps that stacking
                    context contained to this pane so it can't paint over the command palette or toasts.
                -->
                <div class="isolate flex min-h-0 min-w-0 flex-2 flex-col">
                    <div
                        class="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-4 py-2 text-xs text-muted"
                    >
                        <span
                            class="flex min-w-0 items-center gap-x-2 max-[899px]:basis-full"
                            :class="{ 'min-[900px]:hidden': !isMaximized }"
                        >
                            <span class="min-w-0 wrap-anywhere text-fg">
                                {{ currentProject
                                }}<span class="text-muted"> / </span
                                >{{ snippetName }}
                            </span>
                            <span aria-hidden="true" class="max-[899px]:hidden"
                                >·</span
                            >
                        </span>
                        <span>
                            {{ versionLabel }}
                        </span>
                        <WatcherToggleMenu
                            v-if="isLaravelTarget"
                            class="ml-auto"
                            :watchers="watcherToggleItems"
                            @toggle="toggleWatcher"
                        />
                    </div>
                    <RunSummary v-if="debug" :debug="debug" />
                    <div
                        v-if="debug"
                        role="tablist"
                        aria-label="Output views"
                        class="flex shrink-0 flex-wrap gap-x-1 border-b border-line px-2"
                    >
                        <template
                            v-for="filter in feedFilters"
                            :key="filter.value"
                        >
                            <button
                                :id="outputTabId(filter.value)"
                                type="button"
                                role="tab"
                                aria-controls="snippet-output"
                                :aria-selected="activeTab === filter.value"
                                :tabindex="activeTab === filter.value ? 0 : -1"
                                class="flex shrink-0 items-baseline gap-1 px-1.5 py-1.5 text-sm whitespace-nowrap"
                                :class="
                                    activeTab === filter.value
                                        ? 'font-medium text-fg shadow-[inset_0_-2px_0_var(--measure)]'
                                        : 'text-muted hover:text-fg'
                                "
                                @click="activeTab = filter.value"
                                @keydown="onTabKeydown"
                            >
                                {{ filter.label }}
                                <span
                                    class="font-mono text-xs font-normal text-muted tabular-nums"
                                >
                                    {{ filterCount(filter.value) }}
                                </span>
                            </button>
                            <button
                                v-if="filter.value === 'all'"
                                :id="outputTabId('timeline')"
                                type="button"
                                role="tab"
                                aria-controls="snippet-output"
                                :aria-selected="activeTab === 'timeline'"
                                :tabindex="activeTab === 'timeline' ? 0 : -1"
                                class="shrink-0 px-1.5 py-1.5 text-sm whitespace-nowrap"
                                :class="
                                    activeTab === 'timeline'
                                        ? 'font-medium text-fg shadow-[inset_0_-2px_0_var(--measure)]'
                                        : 'text-muted hover:text-fg'
                                "
                                @click="activeTab = 'timeline'"
                                @keydown="onTabKeydown"
                            >
                                Timeline
                            </button>
                        </template>
                    </div>
                    <div
                        v-if="debug && activeTab === 'query'"
                        class="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-1 text-xs text-muted"
                    >
                        <span>{{ querySummary(debug) }}</span>
                        <div class="flex items-center gap-1">
                            <span>Sort</span>
                            <button
                                v-for="option in querySorts"
                                :key="option.value"
                                type="button"
                                :aria-pressed="querySort === option.value"
                                class="rounded-sm px-2 py-1"
                                :class="
                                    querySort === option.value
                                        ? 'bg-line/60 text-fg'
                                        : 'hover:bg-line/40 hover:text-fg'
                                "
                                @click="querySort = option.value"
                            >
                                {{ option.label }}
                            </button>
                        </div>
                    </div>
                    <div
                        v-if="debug && activeTab === 'model'"
                        class="shrink-0 border-b border-line px-4 py-2 text-xs text-muted"
                    >
                        {{ modelSummary(debug) }}
                    </div>
                    <div
                        id="snippet-output"
                        :role="debug ? 'tabpanel' : 'region'"
                        :aria-label="debug ? undefined : 'Snippet output'"
                        :aria-labelledby="
                            debug ? outputTabId(activeTab) : undefined
                        "
                        class="min-h-0 flex-1 overflow-auto"
                    >
                        <p v-if="!hasRun" class="px-4 py-6 text-sm text-muted">
                            Run the snippet to see its output here.
                            <span class="mt-2 block">
                                <kbd
                                    class="rounded-sm border border-b-2 border-line bg-canvas px-1.5 py-0.5 font-mono text-fg"
                                    >{{ runShortcut }}</kbd
                                >
                            </span>
                        </p>
                        <p
                            v-else-if="ranWithoutOutput && activeTab === 'all'"
                            class="px-4 py-6 text-sm text-muted"
                        >
                            No output. Return a value or call dump() to see it
                            here.
                        </p>
                        <OutputFeed
                            v-else-if="activeTab !== 'timeline'"
                            :items="feedEntries"
                            :filter="activeTab"
                            :sort="activeTab === 'query' ? querySort : 'recent'"
                            @navigate="revealEditorLine"
                        />
                        <RunTimeline
                            v-else-if="debug"
                            :debug="debug"
                            :unmeasured="unmeasuredKinds"
                        />
                    </div>
                </div>
            </div>
        </main>

        <p
            v-if="errorMessage"
            role="alert"
            class="fixed right-4 bottom-4 rounded-md border border-danger/40 bg-surface px-4 py-3 text-sm text-danger shadow-2xl"
        >
            {{ errorMessage }}
        </p>
        <p
            v-if="saveError"
            role="alert"
            class="fixed top-4 right-4 rounded-md border border-danger/40 bg-surface px-4 py-3 text-sm text-danger shadow-2xl"
        >
            {{ saveError }}
        </p>
    </div>
</template>
