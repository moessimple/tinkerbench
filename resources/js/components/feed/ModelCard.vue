<script setup lang="ts">
import { computed } from 'vue';
import type { FeedItem } from '@/types';
import Card from '../Card.vue';

const props = defineProps<{ entry: Extract<FeedItem, { kind: 'model' }> }>();
defineEmits<{ navigate: [line: number] }>();

const copyText = computed(
    () => `${props.entry.model} hydrated ${props.entry.count}×`,
);
</script>

<template>
    <Card
        label="Model"
        :line="entry.line"
        :copy="copyText"
        @navigate="$emit('navigate', $event)"
    >
        <p class="wrap-anywhere">
            <strong>{{ entry.model }}</strong> hydrated {{ entry.count }}×
        </p>
    </Card>
</template>
