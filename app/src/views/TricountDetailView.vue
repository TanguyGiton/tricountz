<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useTricountsStore } from '@/stores/tricounts'
import ThemeToggle from '@/components/ThemeToggle.vue'

const route = useRoute()
const router = useRouter()
const store = useTricountsStore()

const tricountKey = computed(() => route.params.key as string)

type Tab = 'balances' | 'expenses' | 'stats'
const activeTab = ref<Tab>('balances')

const searchQuery = ref('')
const filterPaidBy = ref<string | null>(null)
const sortBy = ref<'date' | 'amount'>('date')
const sortDesc = ref(true)

const filteredExpenses = computed(() => {
  if (!store.currentTricount?.expenses) return []
  let list = [...store.currentTricount.expenses]

  if (searchQuery.value.trim()) {
    const q = searchQuery.value.toLowerCase()
    list = list.filter(e => e.description.toLowerCase().includes(q))
  }

  if (filterPaidBy.value) {
    list = list.filter(e => e.paidBy.id === filterPaidBy.value)
  }

  list.sort((a, b) => {
    const cmp = sortBy.value === 'date'
      ? new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime()
      : a.amount - b.amount
    return sortDesc.value ? -cmp : cmp
  })

  return list
})

const stats = computed(() => {
  const expenses = store.currentTricount?.expenses || []
  const participants = store.currentTricount?.participants || []

  const total = expenses.reduce((s, e) => s + e.amount, 0)
  const avgPerPerson = participants.length ? total / participants.length : 0

  const byPayer = new Map<string, { name: string; total: number }>()
  for (const e of expenses) {
    const id = e.paidBy.id
    const name = e.paidBy.displayName || e.paidBy.name || 'Inconnu'
    const cur = byPayer.get(id) || { name, total: 0 }
    cur.total += e.amount
    byPayer.set(id, cur)
  }
  const payers = [...byPayer.values()].sort((a, b) => b.total - a.total)

  return { total, avgPerPerson, payers, expenseCount: expenses.length }
})

onMounted(async () => {
  await store.init()
  if (tricountKey.value && !store.currentTricount) {
    try { await store.loadTricount(tricountKey.value) }
    catch { router.push('/tricounts') }
  }
})

async function refresh() {
  if (tricountKey.value) await store.loadTricount(tricountKey.value)
}

function goBack() {
  store.clearCurrentTricount()
  router.push('/tricounts')
}

function fmt(n: number) {
  return n.toFixed(2) + ' ' + (store.currentTricount?.currency || '€')
}

function fmtDate(d: string) {
  return new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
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
        <h1 class="flex-1 font-semibold text-neutral-900 dark:text-white truncate">
          {{ store.currentTricount?.title || 'Tricount' }}
        </h1>
        <router-link :to="`/tricount/${tricountKey}/history`" class="p-2.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors">
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
          </svg>
        </router-link>
        <button @click="refresh" :disabled="store.loading" class="p-2.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors disabled:opacity-50">
          <svg class="w-5 h-5" :class="{ 'animate-spin': store.loading }" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/>
          </svg>
        </button>
        <ThemeToggle />
      </div>
    </header>

    <!-- Changes notification -->
    <div
      v-if="store.lastChanges.length > 0"
      @click="$router.push(`/tricount/${tricountKey}/history`)"
      class="bg-amber-50 dark:bg-amber-500/10 border-b border-amber-200 dark:border-amber-500/20 px-4 py-2 cursor-pointer hover:bg-amber-100 dark:hover:bg-amber-500/20 transition-colors"
    >
      <div class="max-w-2xl mx-auto flex items-center gap-2 text-sm text-amber-700 dark:text-amber-400">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>
        </svg>
        <span>{{ store.lastChanges.length }} changement(s) détecté(s)</span>
        <span class="ml-auto">Voir →</span>
      </div>
    </div>

    <!-- Tabs -->
    <div class="sticky top-14 z-40 bg-white dark:bg-neutral-950 border-b border-neutral-200 dark:border-neutral-800">
      <div class="max-w-2xl mx-auto px-4 flex">
        <button
          v-for="tab in [
            { id: 'balances' as Tab, label: 'Soldes' },
            { id: 'expenses' as Tab, label: 'Dépenses' },
            { id: 'stats' as Tab, label: 'Stats' }
          ]"
          :key="tab.id"
          @click="activeTab = tab.id"
          class="px-4 py-3 text-sm font-medium border-b-2 -mb-px transition-colors"
          :class="activeTab === tab.id
            ? 'border-neutral-900 dark:border-white text-neutral-900 dark:text-white'
            : 'border-transparent text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300'"
        >
          {{ tab.label }}
        </button>
      </div>
    </div>

    <main class="max-w-2xl mx-auto px-4 py-6">
      <!-- Loading -->
      <div v-if="store.loading && !store.currentTricount" class="space-y-4">
        <div class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 p-4">
          <div class="space-y-3">
            <div class="h-4 w-1/3 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse"></div>
            <div class="h-8 w-1/2 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse"></div>
          </div>
        </div>
      </div>

      <template v-else-if="store.currentTricount">
        <!-- Tab: Balances -->
        <div v-if="activeTab === 'balances'" class="space-y-4">
          <!-- Summary -->
          <div class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 p-4">
            <div class="grid grid-cols-3 gap-4 text-center">
              <div>
                <div class="text-2xl font-semibold text-neutral-900 dark:text-white">{{ fmt(stats.total) }}</div>
                <div class="text-xs text-neutral-500 mt-1">Total</div>
              </div>
              <div>
                <div class="text-2xl font-semibold text-neutral-900 dark:text-white">{{ store.currentTricount.participants.length }}</div>
                <div class="text-xs text-neutral-500 mt-1">Participants</div>
              </div>
              <div>
                <div class="text-2xl font-semibold text-neutral-900 dark:text-white">{{ stats.expenseCount }}</div>
                <div class="text-xs text-neutral-500 mt-1">Dépenses</div>
              </div>
            </div>
          </div>

          <!-- Balances -->
          <div class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-100 dark:divide-neutral-800">
            <div
              v-for="balance in store.currentTricount.balances"
              :key="balance.user.id"
              class="p-4 flex items-center justify-between"
            >
              <div class="flex items-center gap-3">
                <div class="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-sm font-medium text-neutral-600 dark:text-neutral-400">
                  {{ (balance.user.displayName || balance.user.name || '?').charAt(0) }}
                </div>
                <span class="font-medium text-neutral-900 dark:text-white">
                  {{ balance.user.displayName || balance.user.name || balance.user.id }}
                </span>
              </div>
              <span
                class="font-semibold tabular-nums"
                :class="{
                  'text-emerald-600 dark:text-emerald-400': balance.balance > 0,
                  'text-red-600 dark:text-red-400': balance.balance < 0,
                  'text-neutral-400': balance.balance === 0
                }"
              >
                {{ balance.balance > 0 ? '+' : '' }}{{ fmt(balance.balance) }}
              </span>
            </div>
          </div>
        </div>

        <!-- Tab: Expenses -->
        <div v-if="activeTab === 'expenses'" class="space-y-4">
          <!-- Filters -->
          <div class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 flex flex-wrap gap-2">
            <input
              v-model="searchQuery"
              type="text"
              placeholder="Rechercher..."
              class="flex-1 min-w-[150px] px-3 py-2 rounded-lg text-sm bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
            />
            <select
              v-model="filterPaidBy"
              class="px-3 py-2 rounded-lg text-sm bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
            >
              <option :value="null">Tous</option>
              <option v-for="p in store.currentTricount.participants" :key="p.id" :value="p.id">
                {{ p.displayName || p.name }}
              </option>
            </select>
            <button
              @click="sortBy = sortBy === 'date' ? 'amount' : 'date'"
              class="px-3 py-2 rounded-lg text-sm font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
            >
              {{ sortBy === 'date' ? '📅 Date' : '💰 Montant' }}
            </button>
          </div>

          <!-- List -->
          <div v-if="filteredExpenses.length" class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-100 dark:divide-neutral-800">
            <div v-for="expense in filteredExpenses" :key="expense.id" class="p-4">
              <div class="flex items-start justify-between gap-4">
                <div class="flex-1 min-w-0">
                  <h4 class="font-medium text-neutral-900 dark:text-white truncate">{{ expense.description }}</h4>
                  <p class="text-sm text-neutral-500 mt-0.5">
                    {{ expense.paidBy.displayName || expense.paidBy.name }}
                    <span v-if="expense.date" class="text-neutral-400"> · {{ fmtDate(expense.date) }}</span>
                  </p>
                  <p v-if="expense.paidFor.length" class="text-xs text-neutral-400 mt-1">
                    → {{ expense.paidFor.map(p => p.displayName || p.name).join(', ') }}
                  </p>
                </div>
                <span class="font-semibold text-neutral-900 dark:text-white tabular-nums whitespace-nowrap">{{ fmt(expense.amount) }}</span>
              </div>
            </div>
          </div>

          <div v-else class="text-center py-12 text-neutral-500">Aucune dépense</div>
        </div>

        <!-- Tab: Stats -->
        <div v-if="activeTab === 'stats'" class="space-y-4">
          <!-- KPIs -->
          <div class="grid grid-cols-2 gap-3">
            <div class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 p-4">
              <div class="text-xs text-neutral-500 uppercase tracking-wide">Total</div>
              <div class="text-xl font-semibold text-neutral-900 dark:text-white mt-1">{{ fmt(stats.total) }}</div>
            </div>
            <div class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 p-4">
              <div class="text-xs text-neutral-500 uppercase tracking-wide">Par personne</div>
              <div class="text-xl font-semibold text-neutral-900 dark:text-white mt-1">{{ fmt(stats.avgPerPerson) }}</div>
            </div>
          </div>

          <!-- Top payer -->
          <div v-if="stats.payers[0]" class="bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-500/10 dark:to-orange-500/10 rounded-xl border border-amber-200 dark:border-amber-500/20 p-4">
            <div class="flex items-center gap-3">
              <span class="text-2xl">🏆</span>
              <div>
                <div class="text-xs text-amber-700 dark:text-amber-400 uppercase tracking-wide">Plus gros contributeur</div>
                <div class="font-semibold text-neutral-900 dark:text-white">{{ stats.payers[0].name }}</div>
                <div class="text-sm text-amber-600 dark:text-amber-400">{{ fmt(stats.payers[0].total) }}</div>
              </div>
            </div>
          </div>

          <!-- By payer -->
          <div class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 p-4">
            <h3 class="text-xs text-neutral-500 uppercase tracking-wide mb-4">Répartition</h3>
            <div class="space-y-3">
              <div v-for="payer in stats.payers" :key="payer.name">
                <div class="flex justify-between text-sm mb-1">
                  <span class="text-neutral-700 dark:text-neutral-300">{{ payer.name }}</span>
                  <span class="font-medium text-neutral-900 dark:text-white">{{ fmt(payer.total) }}</span>
                </div>
                <div class="h-1.5 bg-neutral-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                  <div class="h-full bg-indigo-500 rounded-full transition-all duration-500" :style="{ width: `${(payer.total / stats.total) * 100}%` }"/>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>

      <!-- Error -->
      <div v-else-if="store.error" class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 p-6 text-center">
        <p class="text-red-600 dark:text-red-400">{{ store.error }}</p>
      </div>
    </main>
  </div>
</template>
