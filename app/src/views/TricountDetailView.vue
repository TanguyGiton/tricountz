<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useTricountsStore } from '@/stores/tricounts'
import ThemeToggle from '@/components/ThemeToggle.vue'
import { Line } from 'vue-chartjs'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
} from 'chart.js'
import * as XLSX from 'xlsx'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler)

const route = useRoute()
const router = useRouter()
const store = useTricountsStore()

const tricountKey = computed(() => route.params.key as string)

type Tab = 'balances' | 'expenses' | 'profile' | 'stats'
const activeTab = ref<Tab>('balances')

const searchQuery = ref('')
const filterPaidBy = ref('')
const sortBy = ref<'date' | 'amount'>('date')
const sortDesc = ref(true)

// Vue par personne
const selectedPerson = ref('')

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

  // Les montants de l'API sont négatifs, on utilise Math.abs pour l'affichage
  const total = Math.abs(expenses.reduce((s, e) => s + e.amount, 0))
  const avgPerPerson = participants.length ? total / participants.length : 0

  const byPayer = new Map<string, { name: string; total: number }>()
  for (const e of expenses) {
    const id = e.paidBy.id
    const name = e.paidBy.displayName || e.paidBy.name || 'Inconnu'
    const cur = byPayer.get(id) || { name, total: 0 }
    cur.total += Math.abs(e.amount) // Valeur absolue pour le total par payeur
    byPayer.set(id, cur)
  }
  const payers = [...byPayer.values()].sort((a, b) => b.total - a.total)

  return { total, avgPerPerson, payers, expenseCount: expenses.length }
})

// Données pour le graphique d'évolution des soldes
const balanceChartData = computed(() => {
  const expenses = store.currentTricount?.expenses || []
  const participants = store.currentTricount?.participants || []

  if (!expenses.length || !participants.length) return null

  // Trier les dépenses par date
  const sortedExpenses = [...expenses].sort((a, b) =>
    new Date(a.date || a.created || 0).getTime() - new Date(b.date || b.created || 0).getTime()
  )

  // Initialiser les soldes à 0 pour chaque participant
  const balances: Record<string, number[]> = {}
  const runningBalance: Record<string, number> = {}

  for (const p of participants) {
    const name = p.displayName || p.name
    balances[name] = [0] // Commencer à 0
    runningBalance[name] = 0
  }

  // Calculer l'évolution du solde après chaque dépense
  const labels = ['Début']

  for (const expense of sortedExpenses) {
    // Calculer l'impact de cette dépense sur chaque participant
    for (const p of participants) {
      const name = p.displayName || p.name
      const isPayer = expense.paidBy.id === p.id
      const myAllocation = expense.paidFor.find(pf => pf.id === p.id)

      // S'assurer que les tableaux existent
      if (!balances[name]) balances[name] = [0]
      if (runningBalance[name] === undefined) runningBalance[name] = 0

      if (isPayer) {
        const myShare = myAllocation?.share ?? 0
        runningBalance[name] -= expense.amount - myShare
      } else if (myAllocation?.share !== undefined) {
        runningBalance[name] += myAllocation.share
      }

      balances[name].push(runningBalance[name])
    }

    // Label: date ou description courte
    const date = expense.date ? new Date(expense.date) : null
    const label = date
      ? date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })
      : expense.description.slice(0, 10)
    labels.push(label)
  }

  // Couleurs pour les participants
  const colors = [
    { bg: 'rgba(99, 102, 241, 0.1)', border: 'rgb(99, 102, 241)' },   // indigo
    { bg: 'rgba(236, 72, 153, 0.1)', border: 'rgb(236, 72, 153)' },   // pink
    { bg: 'rgba(34, 197, 94, 0.1)', border: 'rgb(34, 197, 94)' },     // green
    { bg: 'rgba(249, 115, 22, 0.1)', border: 'rgb(249, 115, 22)' },   // orange
    { bg: 'rgba(14, 165, 233, 0.1)', border: 'rgb(14, 165, 233)' },   // sky
    { bg: 'rgba(168, 85, 247, 0.1)', border: 'rgb(168, 85, 247)' },   // purple
  ]

  const datasets = participants.map((p, i) => {
    const name = p.displayName || p.name
    const colorIndex = i % colors.length
    const borderColor = colors[colorIndex]?.border ?? 'rgb(99, 102, 241)'
    const bgColor = colors[colorIndex]?.bg ?? 'rgba(99, 102, 241, 0.1)'
    return {
      label: name,
      data: balances[name] || [],
      borderColor,
      backgroundColor: bgColor,
      fill: false,
      tension: 0.3,
      pointRadius: 2,
      pointHoverRadius: 5,
    }
  })

  return {
    labels,
    datasets,
  }
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const chartOptions: any = {
  responsive: true,
  maintainAspectRatio: false,
  interaction: {
    mode: 'index',
    intersect: false,
  },
  plugins: {
    legend: {
      position: 'bottom',
      labels: {
        usePointStyle: true,
        padding: 20,
      }
    },
    tooltip: {
      callbacks: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        label: (ctx: any) => {
          const value = ctx.parsed?.y ?? 0
          const sign = value >= 0 ? '+' : ''
          const label = ctx.dataset?.label || ''
          return `${label}: ${sign}${value.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
        }
      }
    }
  },
  scales: {
    y: {
      grid: {
        color: 'rgba(0, 0, 0, 0.05)',
      },
      ticks: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        callback: (value: any) => {
          const num = typeof value === 'number' ? value : parseFloat(value)
          return num.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ' €'
        }
      }
    },
    x: {
      grid: {
        display: false,
      }
    }
  }
}

// Vue détaillée par personne
const personProfile = computed(() => {
  if (!selectedPerson.value || !store.currentTricount) return null

  const person = store.currentTricount.participants.find(p => p.id === selectedPerson.value)
  if (!person) return null

  const expenses = store.currentTricount.expenses || []
  const participants = store.currentTricount.participants || []
  const balance = store.currentTricount.balances?.find(b => b.user.id === selectedPerson.value)

  // Toutes les dépenses qui concernent cette personne (payées ou partagées)
  // Note: Les montants de l'API Tricount sont NÉGATIFS pour les dépenses
  const relatedExpenses = expenses
    .map(e => {
      const isPayer = e.paidBy.id === selectedPerson.value
      // Récupérer l'allocation exacte de cette personne
      const myAllocation = e.paidFor.find(p => p.id === selectedPerson.value)
      const isInPaidFor = myAllocation !== undefined

      if (!isPayer && !isInPaidFor) return null

      // Utiliser la part exacte de l'allocation (pas une division uniforme)
      const share = myAllocation?.share ?? 0

      // Impact sur le solde (CORRIGÉ pour montants négatifs)
      // Convention: positif = on me doit, négatif = je dois
      let impact = 0
      if (isPayer) {
        // J'ai payé: avec un montant négatif, on inverse la formule
        // balance -= (amount - myShare) → impact = -(amount - share)
        impact = -(e.amount - share)
      }
      if (isInPaidFor && !isPayer) {
        // Quelqu'un a payé pour moi: ma part est négative
        // balance += share → impact = share
        impact = share
      }

      return {
        ...e,
        isPayer,
        isInPaidFor,
        share: Math.abs(share), // Afficher en positif
        impact,
      }
    })
    .filter(Boolean)
    .sort((a, b) => new Date(b!.date || 0).getTime() - new Date(a!.date || 0).getTime())

  // Calcul du solde cumulé
  let runningBalance = 0
  const expensesWithBalance = [...relatedExpenses].reverse().map(e => {
    runningBalance += e!.impact
    return { ...e!, runningBalance }
  }).reverse()

  // Totaux (en valeurs absolues pour l'affichage)
  const totalPaid = Math.abs(expenses
    .filter(e => e.paidBy.id === selectedPerson.value)
    .reduce((s, e) => s + e.amount, 0))

  const totalShare = relatedExpenses
    .filter(e => e!.isInPaidFor || e!.isPayer)
    .reduce((s, e) => s + e!.share, 0) // share est déjà en Math.abs()

  return {
    person,
    balance: balance?.balance || 0,
    totalPaid,
    totalShare,
    expenses: expensesWithBalance,
    expenseCount: relatedExpenses.length,
  }
})

// Récupérer le nom depuis la liste si pas encore chargé
const tricountName = computed(() => {
  if (store.currentTricount?.title) return store.currentTricount.title
  const saved = store.savedTricounts.find(t => t.tricountKey === tricountKey.value)
  return saved?.name || 'Chargement...'
})

onMounted(async () => {
  await store.init()
  if (tricountKey.value) {
    try { await store.loadTricount(tricountKey.value) }
    catch { router.push('/tricounts') }
  }
})

async function refresh() {
  if (tricountKey.value) await store.loadTricount(tricountKey.value, true)
}

function goBack() {
  store.clearCurrentTricount()
  router.push('/tricounts')
}

function selectPerson(id: string) {
  selectedPerson.value = id
  activeTab.value = 'profile'
}

function fmt(n: number) {
  // Formatage avec espaces aux milliers (locale français)
  const formatted = n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return formatted + ' ' + (store.currentTricount?.currency || '€')
}

function fmtDate(d: string) {
  const date = new Date(d)
  const now = new Date()
  const currentYear = now.getFullYear()

  if (date.getFullYear() === currentYear) {
    return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
  }
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
}

function exportToExcel() {
  if (!store.currentTricount?.expenses?.length) return

  const participants = store.currentTricount.participants || []
  const participantNames = [...participants]
    .sort((a, b) => (a.displayName || a.name).localeCompare(b.displayName || b.name))
    .map(p => p.displayName || p.name)

  // En-têtes : Date, Description, Montant, Payé par, puis une colonne par participant
  const headers = ['Date', 'Description', 'Montant', 'Payé par', ...participantNames.map(n => `Part ${n}`)]

  // Données
  const rows = filteredExpenses.value.map(expense => {
    const date = expense.date
      ? new Date(expense.date).toLocaleDateString('fr-FR')
      : ''
    const amount = Math.abs(expense.amount)
    const payer = expense.paidBy.displayName || expense.paidBy.name

    // Part de chaque participant
    const shares = participantNames.map(name => {
      const participant = expense.paidFor.find(p => (p.displayName || p.name) === name)
      return participant?.share ? Math.abs(participant.share) : ''
    })

    return [date, expense.description, amount, payer, ...shares]
  })

  // Ligne de total
  const totalAmount = filteredExpenses.value.reduce((s, e) => s + Math.abs(e.amount), 0)
  const totalShares = participantNames.map(name => {
    const total = filteredExpenses.value.reduce((sum, expense) => {
      const participant = expense.paidFor.find(p => (p.displayName || p.name) === name)
      return sum + (participant?.share ? Math.abs(participant.share) : 0)
    }, 0)
    return total || ''
  })
  rows.push([])
  rows.push(['', 'TOTAL', totalAmount, '', ...totalShares])

  // Créer le workbook
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])

  // Largeur des colonnes
  ws['!cols'] = [
    { wch: 12 },  // Date
    { wch: 40 },  // Description
    { wch: 12 },  // Montant
    { wch: 15 },  // Payé par
    ...participantNames.map(() => ({ wch: 12 }))
  ]

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Dépenses')

  // Télécharger
  const filename = `${store.currentTricount.title || 'tricount'}_depenses.xlsx`
  XLSX.writeFile(wb, filename)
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
          <h1 class="font-semibold text-neutral-900 dark:text-white truncate">
            {{ tricountName }}
          </h1>
          <!-- Sync indicator -->
          <div v-if="store.syncing && store.currentTricount" class="flex items-center gap-1.5 text-xs text-neutral-400">
            <svg class="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
            </svg>
            <span>Synchronisation...</span>
          </div>
        </div>
        <router-link :to="`/tricount/${tricountKey}/history`" class="p-2.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors">
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
          </svg>
        </router-link>
        <button @click="refresh" :disabled="store.loading || store.syncing" class="p-2.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors disabled:opacity-50">
          <svg class="w-5 h-5" :class="{ 'animate-spin': store.loading || store.syncing }" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/>
          </svg>
        </button>
        <a
          :href="`https://tricount.com/${tricountKey}`"
          target="_blank"
          class="p-2.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
          title="Ouvrir dans Tricount"
        >
          <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/>
          </svg>
        </a>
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
      <div class="max-w-2xl mx-auto px-4 flex overflow-x-auto scrollbar-hide">
        <button
          v-for="tab in [
            { id: 'balances' as Tab, label: 'Soldes' },
            { id: 'expenses' as Tab, label: 'Dépenses' },
            { id: 'profile' as Tab, label: 'Par personne' },
            { id: 'stats' as Tab, label: 'Stats' }
          ]"
          :key="tab.id"
          @click="activeTab = tab.id"
          class="px-4 py-3 text-sm font-medium border-b-2 -mb-px transition-colors whitespace-nowrap"
          :class="activeTab === tab.id
            ? 'border-neutral-900 dark:border-white text-neutral-900 dark:text-white'
            : 'border-transparent text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300'"
        >
          {{ tab.label }}
        </button>
      </div>
    </div>

    <main class="max-w-2xl mx-auto px-4 py-6">
      <!-- Full page loading (first load) -->
      <div v-if="store.loading && !store.currentTricount" class="space-y-4">
        <!-- Summary skeleton -->
        <div class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 p-4">
          <div class="grid grid-cols-3 gap-4">
            <div v-for="i in 3" :key="i" class="text-center space-y-2">
              <div class="h-8 w-20 mx-auto bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse"></div>
              <div class="h-3 w-12 mx-auto bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse"></div>
            </div>
          </div>
        </div>
        <!-- Balance skeletons -->
        <div class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-100 dark:divide-neutral-800">
          <div v-for="i in 4" :key="i" class="p-4 flex items-center justify-between">
            <div class="flex items-center gap-3">
              <div class="w-8 h-8 rounded-full bg-neutral-200 dark:bg-neutral-800 animate-pulse"></div>
              <div class="h-4 w-24 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse"></div>
            </div>
            <div class="h-5 w-16 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse"></div>
          </div>
        </div>
      </div>

      <!-- Content with data -->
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
              @click="selectPerson(balance.user.id)"
              class="p-4 flex items-center justify-between cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors"
            >
              <div class="flex items-center gap-3">
                <div class="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-sm font-medium text-neutral-600 dark:text-neutral-400">
                  {{ (balance.user.displayName || balance.user.name || '?').charAt(0) }}
                </div>
                <span class="font-medium text-neutral-900 dark:text-white">
                  {{ balance.user.displayName || balance.user.name || balance.user.id }}
                </span>
              </div>
              <div class="flex items-center gap-2">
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
                <svg class="w-4 h-4 text-neutral-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9 5l7 7-7 7"/>
                </svg>
              </div>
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
              <option value="">Payé par: Tous</option>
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
            <button
              @click="exportToExcel"
              :disabled="!filteredExpenses.length"
              class="px-3 py-2 rounded-lg text-sm font-medium bg-emerald-100 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-200 dark:hover:bg-emerald-500/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
              title="Exporter en Excel"
            >
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/>
              </svg>
              <span class="hidden sm:inline">Excel</span>
            </button>
          </div>

          <!-- List -->
          <div v-if="filteredExpenses.length" class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-100 dark:divide-neutral-800">
            <div v-for="expense in filteredExpenses" :key="expense.id" class="p-4">
              <div class="flex items-start justify-between gap-4">
                <div class="flex-1 min-w-0">
                  <h4 class="font-medium text-neutral-900 dark:text-white truncate">{{ expense.description }}</h4>
                  <p class="text-sm text-neutral-500 mt-0.5">
                    💳 {{ expense.paidBy.displayName || expense.paidBy.name }}
                    <span
                      v-if="!expense.paidFor.some(p => p.id === expense.paidBy.id)"
                      class="text-amber-500 dark:text-amber-400"
                    > (non inclus)</span>
                    <span v-if="expense.date" class="text-neutral-400"> · {{ fmtDate(expense.date) }}</span>
                  </p>
                  <!-- Répartition détaillée (triée par nom) -->
                  <div v-if="expense.paidFor.length" class="mt-2 flex flex-wrap gap-1.5">
                    <span
                      v-for="person in [...expense.paidFor].sort((a, b) => (a.displayName || a.name).localeCompare(b.displayName || b.name))"
                      :key="person.id"
                      class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400"
                    >
                      {{ person.displayName || person.name }}
                      <span class="font-medium">{{ fmt(Math.abs(person.share || 0)) }}</span>
                    </span>
                  </div>
                </div>
                <span class="font-semibold text-neutral-900 dark:text-white tabular-nums whitespace-nowrap">{{ fmt(Math.abs(expense.amount)) }}</span>
              </div>
            </div>
          </div>

          <div v-else class="text-center py-12 text-neutral-500">Aucune dépense</div>
        </div>

        <!-- Tab: Profile (Vue par personne) -->
        <div v-if="activeTab === 'profile'" class="space-y-4">
          <!-- Person selector -->
          <div class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 p-3">
            <select
              v-model="selectedPerson"
              class="w-full px-3 py-2 rounded-lg text-sm bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
            >
              <option value="">Sélectionner une personne...</option>
              <option v-for="p in store.currentTricount.participants" :key="p.id" :value="p.id">
                {{ p.displayName || p.name }}
              </option>
            </select>
          </div>

          <!-- Profile content -->
          <template v-if="personProfile">
            <!-- Summary card -->
            <div class="bg-gradient-to-br from-indigo-500 to-indigo-600 rounded-xl p-4 text-white">
              <div class="flex items-center gap-3 mb-4">
                <div class="w-12 h-12 rounded-full bg-white/20 flex items-center justify-center text-xl font-bold">
                  {{ (personProfile.person.displayName || personProfile.person.name || '?').charAt(0) }}
                </div>
                <div>
                  <h2 class="text-lg font-semibold">{{ personProfile.person.displayName || personProfile.person.name }}</h2>
                  <p class="text-sm text-white/70">{{ personProfile.expenseCount }} dépense(s) concernée(s)</p>
                </div>
              </div>

              <div class="grid grid-cols-3 gap-4 text-center">
                <div>
                  <div class="text-xl font-bold">{{ fmt(personProfile.totalPaid) }}</div>
                  <div class="text-xs text-white/70">Payé</div>
                </div>
                <div>
                  <div class="text-xl font-bold">{{ fmt(personProfile.totalShare) }}</div>
                  <div class="text-xs text-white/70">Part</div>
                </div>
                <div>
                  <div class="text-xl font-bold" :class="personProfile.balance >= 0 ? 'text-emerald-200' : 'text-red-200'">
                    {{ personProfile.balance >= 0 ? '+' : '' }}{{ fmt(personProfile.balance) }}
                  </div>
                  <div class="text-xs text-white/70">Solde</div>
                </div>
              </div>
            </div>

            <!-- Expense list with running balance -->
            <div v-if="personProfile.expenses.length" class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-100 dark:divide-neutral-800">
              <div v-for="expense in personProfile.expenses" :key="expense.id" class="p-4">
                <div class="flex items-start gap-3">
                  <!-- Indicator -->
                  <div
                    class="w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold shrink-0"
                    :class="expense.isPayer
                      ? 'bg-emerald-100 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'bg-red-100 dark:bg-red-500/10 text-red-600 dark:text-red-400'"
                  >
                    {{ expense.isPayer ? '💳' : '📥' }}
                  </div>

                  <div class="flex-1 min-w-0">
                    <h4 class="font-medium text-neutral-900 dark:text-white truncate">{{ expense.description }}</h4>
                    <p class="text-sm text-neutral-500 mt-0.5">
                      <template v-if="expense.isPayer">
                        💳 Payé {{ fmt(Math.abs(expense.amount)) }}
                        <span
                          v-if="!expense.isInPaidFor"
                          class="text-amber-500 dark:text-amber-400"
                        >(non inclus)</span>
                      </template>
                      <template v-else>
                        💳 {{ expense.paidBy.displayName || expense.paidBy.name }} · {{ fmt(Math.abs(expense.amount)) }}
                        <span
                          v-if="!expense.paidFor.some(p => p.id === expense.paidBy.id)"
                          class="text-amber-500 dark:text-amber-400"
                        >(non inclus)</span>
                      </template>
                      <span v-if="expense.date" class="text-neutral-400"> · {{ fmtDate(expense.date) }}</span>
                    </p>

                    <!-- Répartition détaillée (triée par nom) -->
                    <div class="mt-2 flex flex-wrap gap-1.5">
                      <span
                        v-for="person in [...expense.paidFor].sort((a, b) => (a.displayName || a.name).localeCompare(b.displayName || b.name))"
                        :key="person.id"
                        class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs"
                        :class="person.id === selectedPerson
                          ? 'bg-indigo-100 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 ring-1 ring-indigo-500/30'
                          : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400'"
                      >
                        {{ person.displayName || person.name }}
                        <span class="font-medium">{{ fmt(Math.abs(person.share || 0)) }}</span>
                      </span>
                    </div>
                  </div>

                  <div class="text-right shrink-0">
                    <div
                      class="font-semibold tabular-nums"
                      :class="expense.impact >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'"
                    >
                      {{ expense.impact >= 0 ? '+' : '' }}{{ fmt(expense.impact) }}
                    </div>
                    <div class="text-xs text-neutral-400 mt-1 tabular-nums">
                      Solde: {{ expense.runningBalance >= 0 ? '+' : '' }}{{ fmt(expense.runningBalance) }}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div v-else class="text-center py-12 text-neutral-500">
              Aucune dépense concernant cette personne
            </div>
          </template>

          <!-- Empty state -->
          <div v-else class="text-center py-16">
            <div class="w-12 h-12 mx-auto mb-4 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center">
              <svg class="w-6 h-6 text-neutral-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/>
              </svg>
            </div>
            <h3 class="font-medium text-neutral-900 dark:text-white mb-1">Vue par personne</h3>
            <p class="text-sm text-neutral-500">Sélectionnez un participant pour voir son historique et l'évolution de son solde</p>
          </div>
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
            <h3 class="text-xs text-neutral-500 uppercase tracking-wide mb-4">Répartition des paiements</h3>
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

          <!-- Graphique d'évolution des soldes -->
          <div v-if="balanceChartData" class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 p-4">
            <h3 class="text-xs text-neutral-500 uppercase tracking-wide mb-4">Évolution des soldes</h3>
            <div class="h-64">
              <Line :data="balanceChartData" :options="chartOptions" />
            </div>
            <p class="text-xs text-neutral-400 mt-3 text-center">
              Solde positif = on vous doit · Solde négatif = vous devez
            </p>
          </div>
        </div>
      </template>

      <!-- Error -->
      <div v-else-if="store.error" class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 p-6 text-center">
        <p class="text-red-600 dark:text-red-400">{{ store.error }}</p>
        <button @click="refresh" class="mt-4 px-4 py-2 rounded-lg text-sm font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors">
          Réessayer
        </button>
      </div>
    </main>
  </div>
</template>
