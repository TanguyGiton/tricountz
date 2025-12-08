<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useTricountsStore } from '@/stores/tricounts'
import type { Change } from '@/stores/tricounts'
import ThemeToggle from '@/components/ThemeToggle.vue'

const route = useRoute()
const router = useRouter()
const store = useTricountsStore()

const tricountKey = computed(() => route.params.key as string)
const history = ref<{ changes: Change[]; lastSyncAt?: string; name?: string }>({ changes: [] })
const loading = ref(true)

const filterType = ref<string | null>(null)
const searchQuery = ref('')

const types = [
  { id: 'tricount_created', label: 'Création', icon: '✦' },
  { id: 'expense_added', label: 'Ajout', icon: '+' },
  { id: 'expense_removed', label: 'Suppression', icon: '−' },
  { id: 'expense_modified', label: 'Modif.', icon: '~' },
  { id: 'participant_added', label: 'Membre', icon: '•' },
]

const filteredChanges = computed(() => {
  let list = history.value.changes
  if (filterType.value) list = list.filter(c => c.type === filterType.value)
  if (searchQuery.value.trim()) {
    const q = searchQuery.value.toLowerCase()
    list = list.filter(c => c.description.toLowerCase().includes(q))
  }
  // Trier par date décroissante (plus récents en premier)
  return [...list].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
})

const groupedChanges = computed(() => {
  const groups: Record<string, Change[]> = {}
  const now = new Date()
  const currentYear = now.getFullYear()

  for (const change of filteredChanges.value) {
    const date = new Date(change.timestamp)
    const dateYear = date.getFullYear()

    // Ajouter l'année si différente de l'année en cours
    const options: Intl.DateTimeFormatOptions = dateYear === currentYear
      ? { weekday: 'long', day: 'numeric', month: 'long' }
      : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }

    const dateStr = date.toLocaleDateString('fr-FR', options)
    if (!groups[dateStr]) groups[dateStr] = []
    groups[dateStr].push(change)
  }
  return groups
})

onMounted(async () => {
  await store.init()
  if (tricountKey.value) {
    loading.value = true
    try {
      history.value = await store.getAuditHistory(tricountKey.value)
    } finally {
      loading.value = false
    }
  }
})

function goBack() {
  router.push(`/tricount/${tricountKey.value}`)
}

function getType(type: string) {
  return types.find(t => t.id === type) || { label: 'Autre', icon: '•' }
}

function formatTime(d: string) {
  return new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
}

function parseDescription(desc: string) {
  const match = desc.match(/(-?\d+\.?\d*)\s*(EUR|€)/i)
  if (match?.[1]) {
    const num = Math.abs(parseFloat(match[1]))
    const amount = num.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
    const text = desc.replace(/-?\d+\.?\d*\s*(EUR|€)/i, '').replace(/\s*-\s*$/, '').trim()
    return { text, amount }
  }
  return { text: desc }
}
</script>

<template>
  <div class="min-h-screen bg-neutral-50 dark:bg-neutral-950">
    <!-- Header -->
    <header class="sticky top-0 z-50 bg-white/80 dark:bg-neutral-950/80 backdrop-blur-xl border-b border-neutral-200 dark:border-neutral-800">
      <div class="max-w-2xl mx-auto px-4 h-14 flex items-center gap-3">
        <button @click="goBack" class="p-2.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors">
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M15 19l-7-7 7-7"/>
          </svg>
        </button>
        <div class="flex-1 min-w-0">
          <h1 class="font-semibold text-neutral-900 dark:text-white truncate">Historique</h1>
          <p class="text-xs text-neutral-500 truncate">{{ history.name }} · {{ history.changes?.length || 0 }} événement(s)</p>
        </div>
        <ThemeToggle />
      </div>
    </header>

    <main class="max-w-2xl mx-auto px-4 py-6 space-y-4">
      <!-- Search + Filters -->
      <div class="space-y-3">
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Rechercher..."
          class="w-full px-4 py-2.5 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
        />
        <div class="flex gap-2 overflow-x-auto scrollbar-hide pb-1">
          <button
            @click="filterType = null"
            class="px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors"
            :class="!filterType
              ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
              : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'"
          >
            Tous
          </button>
          <button
            v-for="t in types"
            :key="t.id"
            @click="filterType = filterType === t.id ? null : t.id"
            class="px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors"
            :class="filterType === t.id
              ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
              : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'"
          >
            {{ t.icon }} {{ t.label }}
          </button>
        </div>
      </div>

      <!-- Loading -->
      <div v-if="loading" class="space-y-3">
        <div v-for="i in 5" :key="i" class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 flex gap-3">
          <div class="w-8 h-8 rounded-lg bg-neutral-200 dark:bg-neutral-800 animate-pulse shrink-0"></div>
          <div class="flex-1 space-y-2">
            <div class="h-4 w-3/4 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse"></div>
            <div class="h-3 w-1/2 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse"></div>
          </div>
        </div>
      </div>

      <!-- Grouped changes -->
      <template v-else-if="Object.keys(groupedChanges).length">
        <div v-for="(changes, date) in groupedChanges" :key="date" class="space-y-2">
          <!-- Date header -->
          <div class="text-xs font-medium text-neutral-400 uppercase tracking-wide py-2 capitalize">{{ date }}</div>

          <!-- Changes -->
          <div class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-100 dark:divide-neutral-800">
            <div v-for="change in changes" :key="change.id" class="p-4 flex gap-3">
              <!-- Icon -->
              <div
                class="w-8 h-8 rounded-lg flex items-center justify-center text-sm font-semibold shrink-0"
                :class="{
                  'bg-emerald-100 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400': change.type.includes('added') || change.type.includes('created'),
                  'bg-red-100 dark:bg-red-500/10 text-red-600 dark:text-red-400': change.type.includes('removed'),
                  'bg-amber-100 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400': change.type.includes('modified'),
                  'bg-neutral-100 dark:bg-neutral-800 text-neutral-500': !change.type.includes('added') && !change.type.includes('removed') && !change.type.includes('modified') && !change.type.includes('created')
                }"
              >
                {{ getType(change.type).icon }}
              </div>

              <!-- Content -->
              <div class="flex-1 min-w-0">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 mb-1">
                      {{ getType(change.type).label }}
                    </span>
                    <p class="text-sm text-neutral-900 dark:text-white leading-snug">{{ parseDescription(change.description).text }}</p>
                    <p class="text-xs text-neutral-400 mt-1">{{ formatTime(change.timestamp) }}</p>
                  </div>
                  <span
                    v-if="parseDescription(change.description).amount"
                    class="text-sm font-semibold tabular-nums whitespace-nowrap"
                    :class="{
                      'text-emerald-600 dark:text-emerald-400': change.type.includes('added'),
                      'text-red-600 dark:text-red-400': change.type.includes('removed'),
                      'text-neutral-900 dark:text-white': !change.type.includes('added') && !change.type.includes('removed')
                    }"
                  >
                    {{ parseDescription(change.description).amount }}
                  </span>
                </div>

                <!-- Details -->
                <div
                  v-if="change.details.before && change.details.after && Object.keys(change.details.after).length"
                  class="mt-2 p-2 rounded-lg bg-neutral-50 dark:bg-neutral-800/50 text-xs space-y-1"
                >
                  <div v-for="(val, key) in change.details.after" :key="key" class="flex gap-2 items-center">
                    <span class="text-neutral-500">{{ key }}:</span>
                    <span class="text-red-500 line-through">{{ change.details.before[key] }}</span>
                    <span class="text-neutral-400">→</span>
                    <span class="text-emerald-600 dark:text-emerald-400">{{ val }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>

      <!-- Empty -->
      <div v-else class="text-center py-16">
        <div class="w-12 h-12 mx-auto mb-4 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center">
          <svg class="w-6 h-6 text-neutral-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
          </svg>
        </div>
        <h3 class="font-medium text-neutral-900 dark:text-white mb-1">Aucun changement</h3>
        <p class="text-sm text-neutral-500">Les modifications apparaîtront ici</p>
      </div>
    </main>
  </div>
</template>
