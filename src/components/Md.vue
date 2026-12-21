<script setup lang="ts">
import { computed } from 'vue'

// Tiny, safe markdown: paragraphs, "- " lists, **bold**, *italic*. Everything else is escaped.
const props = defineProps<{ text: string }>()
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>')
const html = computed(() =>
  props.text
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block.split('\n').filter((l) => l.trim())
      if (lines.length && lines.every((l) => /^\s*[-•]\s+/.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-•]\s+/, ''))}</li>`).join('')}</ul>`
      return `<p>${lines.map(inline).join('<br>')}</p>`
    })
    .join(''),
)
</script>

<template>
  <div class="md" v-html="html" />
</template>
