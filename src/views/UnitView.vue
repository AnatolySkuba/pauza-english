<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { unitById } from '../content'
import { srs } from '../db/store'
import { clips } from '../../shared/audio.js'
import AudioBtn from '../components/AudioBtn.vue'
import Md from '../components/Md.vue'

const route = useRoute()
const router = useRouter()
const unit = computed(() => unitById(String(route.params.id)))
type Tab = 'phrases' | 'grammar' | 'dialogues' | 'interview' | 'ai'
const tab = ref<Tab>('phrases')
const tabs = computed(() =>
  (
    [
      ['phrases', 'Фрази'],
      ['grammar', 'Граматика'],
      ['dialogues', 'Діалоги'],
      ['interview', 'Співбесіда'],
      ['ai', 'З AI'],
    ] as [Tab, string][]
  ).filter(([t]) => (t === 'grammar' ? !!unit.value?.grammar : t === 'dialogues' ? !!unit.value?.dialogues.length : t === 'ai' ? !!unit.value?.aiPractice?.length : true)),
)
const openAnswer = ref<Set<string>>(new Set())
const toast = ref('')

function toggleAnswer(id: string) {
  const s = new Set(openAnswer.value)
  s.has(id) ? s.delete(id) : s.add(id)
  openAnswer.value = s
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.value = 'Скопійовано. Вставте в Gemini Live, ChatGPT або Claude (голосовий режим).'
  } catch {
    toast.value = 'Не вдалося скопіювати — виділіть текст вручну.'
  }
  setTimeout(() => (toast.value = ''), 3500)
}
</script>

<template>
  <div v-if="unit" class="screen">
    <div class="row">
      <button class="icon-btn" @click="router.back()">←</button>
      <div>
        <h1 style="font-size: 1.15rem">{{ unit.titleUk }}</h1>
        <div class="small muted">{{ unit.title }} · {{ unit.level }}</div>
      </div>
    </div>
    <div class="card small">
      <b>Після юніту ви зможете:</b>
      <ul style="margin: 6px 0 0; padding-left: 20px">
        <li v-for="g in unit.goalsUk" :key="g">{{ g }}</li>
      </ul>
    </div>
    <div class="tiles">
      <button v-for="[t, label] in tabs" :key="t" class="tile" :style="tab === t ? 'border-color: var(--accent)' : ''" @click="tab = t">{{ label }}</button>
    </div>

    <div v-if="tab === 'phrases'" class="card">
      <div class="list">
        <div v-for="p in unit.phrases" :key="p.id" class="li">
          <div style="flex: 1">
            <div>{{ srs.has(p.id) ? '' : '◦ ' }}{{ p.en }}</div>
            <div class="uk small">{{ p.uk }}</div>
            <div v-if="p.noteUk" class="small muted">💡 {{ p.noteUk }}</div>
          </div>
          <AudioBtn :clip="clips.phraseEn(p)" />
        </div>
      </div>
      <h3>Слова</h3>
      <div class="list">
        <div v-for="v in unit.vocab" :key="v.id" class="li">
          <div style="flex: 1">
            <div><b>{{ v.en }}</b> — {{ v.uk }}</div>
            <div class="small">{{ v.example }}</div>
            <div class="small uk">{{ v.exampleUk }}</div>
          </div>
          <AudioBtn :clip="clips.vocabEn(v)" />
        </div>
      </div>
    </div>

    <div v-else-if="tab === 'grammar' && unit.grammar" class="card">
      <h2>{{ unit.grammar.titleUk }}</h2>
      <p class="small muted">{{ unit.grammar.title }}</p>
      <Md :text="unit.grammar.explanationUk" />
      <div class="list">
        <div v-for="(x, i) in unit.grammar.examples" :key="i" class="li">
          <div style="flex: 1">
            <div>{{ x.en }}</div>
            <div class="uk small">{{ x.uk }}</div>
          </div>
          <AudioBtn :clip="clips.grammarExample(x)" />
        </div>
      </div>
    </div>

    <template v-else-if="tab === 'dialogues'">
      <div v-for="(d, di) in unit.dialogues" :key="d.id" class="card">
        <h2>{{ d.title }}</h2>
        <p class="small muted">{{ d.contextUk }}</p>
        <div v-for="(l, i) in d.lines" :key="i" class="dlg-line row">
          <div style="flex: 1">
            <div class="sp">{{ d.speakers[l.s] }}</div>
            <div>{{ l.en }}</div>
            <div class="uk small">{{ l.uk }}</div>
          </div>
          <AudioBtn :clip="clips.dialogueLine(di, l)" />
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'interview'">
      <div v-for="q in unit.interview" :key="q.id" class="card">
        <div class="row"><b style="flex: 1">{{ q.q }}</b><AudioBtn :clip="clips.interviewQ(q)" /></div>
        <div class="uk small">{{ q.qUk }}</div>
        <div class="note small" style="margin-top: 8px">💡 {{ q.tipsUk }}</div>
        <button class="btn small ghost" @click="toggleAnswer(q.id)">{{ openAnswer.has(q.id) ? 'Сховати зразок' : 'Показати зразок' }}</button>
        <div v-if="openAnswer.has(q.id)">
          <div class="row"><span class="spacer" /><AudioBtn :clip="clips.interviewAnswer(q)" /></div>
          <p class="small">{{ q.answer }}</p>
          <div class="small">
            <span v-for="k in q.keyPhrases" :key="k" class="kp" style="margin-right: 6px">{{ k }}</span>
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="tab === 'ai'">
      <div v-for="a in unit.aiPractice" :key="a.id" class="card">
        <h2>{{ a.titleUk }}</h2>
        <p class="small">{{ a.prompt }}</p>
        <button class="btn primary small" @click="copy(a.prompt)">📋 Скопіювати промпт</button>
      </div>
      <p class="small muted">Відкрийте Gemini (Live), ChatGPT або Claude у голосовому режимі та вставте промпт — AI проведе рольову розмову на тему юніту.</p>
    </template>
    <div v-if="toast" class="toast small">{{ toast }}</div>
  </div>
  <div v-else class="screen"><p>Юніт не знайдено.</p></div>
</template>
