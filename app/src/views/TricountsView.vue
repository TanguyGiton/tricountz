<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useTricountsStore } from '@/stores/tricounts'
import { useRouter } from 'vue-router'
import ThemeToggle from '@/components/ThemeToggle.vue'

const tricountsStore = useTricountsStore()
const router = useRouter()

const confirmingDelete = ref<string | null>(null)
const loadingTricount = ref<string | null>(null)
let confirmTimeout: ReturnType<typeof setTimeout> | null = null
const searchQuery = ref('')

const filteredTricounts = computed(() => {
  if (!searchQuery.value.trim()) return tricountsStore.savedTricounts
  const q = searchQuery.value.toLowerCase()
  return tricountsStore.savedTricounts.filter(t =>
    t.name.toLowerCase().includes(q) || t.tricountKey.toLowerCase().includes(q)
  )
})

onMounted(() => tricountsStore.init())

async function selectTricount(key: string) {
  if (confirmingDelete.value === key || loadingTricount.value) return
  loadingTricount.value = key

  // Navigation immédiate - le chargement se fait dans la vue détail avec cache
  router.push(`/tricount/${key}`)

  // Reset après navigation
  setTimeout(() => loadingTricount.value = null, 300)
}

function startDelete(key: string) {
  if (confirmTimeout) clearTimeout(confirmTimeout)
  confirmingDelete.value = key
  confirmTimeout = setTimeout(() => confirmingDelete.value = null, 3000)
}

function cancelDelete() {
  if (confirmTimeout) clearTimeout(confirmTimeout)
  confirmingDelete.value = null
}

// Retirer de la liste locale uniquement (les données serveur restent)
function confirmRemove(key: string) {
  if (confirmTimeout) clearTimeout(confirmTimeout)
  confirmingDelete.value = null
  tricountsStore.removeTricount(key)
}

// Supprimer définitivement (local + données serveur)
async function confirmDelete(key: string) {
  if (confirmTimeout) clearTimeout(confirmTimeout)
  confirmingDelete.value = null
  await tricountsStore.deleteTricount(key)
}

function formatDate(dateStr: string) {
  const date = new Date(dateStr)
  const now = new Date()
  const diff = now.getTime() - date.getTime()
  const mins = Math.floor(diff / 60000)
  const hours = Math.floor(diff / 3600000)
  const days = Math.floor(diff / 86400000)

  if (mins < 1) return 'À l\'instant'
  if (mins < 60) return `Il y a ${mins}min`
  if (hours < 24) return `Il y a ${hours}h`
  if (days < 7) return `Il y a ${days}j`
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}
</script>

<template>
  <div class="min-h-screen bg-neutral-50 dark:bg-neutral-950">
    <!-- Header -->
    <header class="sticky top-0 z-50 bg-white/80 dark:bg-neutral-950/80 backdrop-blur-xl border-b border-neutral-200 dark:border-neutral-800">
      <div class="max-w-2xl mx-auto px-4 h-14 flex items-center justify-between">
        <h1 class="text-base font-semibold text-neutral-900 dark:text-white">Tricounts</h1>
        <div class="flex items-center gap-1">
          <ThemeToggle />
          <router-link
            to="/add"
            class="p-2.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
          >
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M12 4v16m8-8H4"/>
            </svg>
          </router-link>
        </div>
      </div>
    </header>

    <main class="max-w-2xl mx-auto px-4 py-6">
      <!-- Search -->
      <div v-if="tricountsStore.hasTricounts" class="mb-6">
        <div class="relative">
          <svg class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
          </svg>
          <input
            v-model="searchQuery"
            type="text"
            placeholder="Rechercher..."
            class="w-full px-4 py-2.5 pl-10 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
          />
        </div>
      </div>

      <!-- Loading -->
      <div v-if="tricountsStore.loading && !tricountsStore.hasTricounts" class="space-y-3">
        <div v-for="i in 3" :key="i" class="bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 p-4">
          <div class="flex items-center gap-4">
            <div class="w-10 h-10 rounded-lg bg-neutral-200 dark:bg-neutral-800 animate-pulse"></div>
            <div class="flex-1 space-y-2">
              <div class="h-4 w-1/3 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse"></div>
              <div class="h-3 w-1/4 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse"></div>
            </div>
          </div>
        </div>
      </div>

      <!-- List -->
      <div v-else-if="tricountsStore.hasTricounts" class="space-y-2">
        <div
          v-if="filteredTricounts.length === 0"
          class="text-center py-12 text-neutral-500"
        >
          Aucun résultat pour "{{ searchQuery }}"
        </div>

        <div
          v-for="tricount in filteredTricounts"
          :key="tricount.tricountKey"
          @click="selectTricount(tricount.tricountKey)"
          class="group bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 cursor-pointer transition-all hover:border-neutral-300 dark:hover:border-neutral-700 hover:shadow-md"
          :class="{
            'ring-2 ring-red-500 dark:ring-red-400': confirmingDelete === tricount.tricountKey,
            'ring-2 ring-indigo-500/50 bg-indigo-50 dark:bg-indigo-500/5': loadingTricount === tricount.tricountKey
          }"
        >
          <div class="flex items-center gap-4">
            <!-- Avatar -->
            <div
              class="w-10 h-10 rounded-lg flex items-center justify-center text-white font-semibold text-sm shrink-0 transition-all"
              :class="loadingTricount === tricount.tricountKey
                ? 'bg-indigo-400 animate-pulse'
                : 'bg-gradient-to-br from-indigo-500 to-indigo-600'"
            >
              <svg v-if="loadingTricount === tricount.tricountKey" class="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
              </svg>
              <span v-else>{{ tricount.name.charAt(0).toUpperCase() }}</span>
            </div>

            <!-- Info -->
            <div class="flex-1 min-w-0">
              <h3 class="font-medium text-neutral-900 dark:text-white truncate">
                {{ tricount.name }}
              </h3>
              <div class="flex items-center gap-3 mt-0.5 text-sm text-neutral-500">
                <span>{{ tricount.currency }}</span>
                <span v-if="tricount.participantsCount">{{ tricount.participantsCount }} pers.</span>
                <span v-if="tricount.expensesCount" class="text-neutral-400">{{ tricount.expensesCount }} dépenses</span>
              </div>
            </div>

            <!-- Meta -->
            <div class="flex items-center gap-2" @click.stop>
              <span v-if="tricount.lastSyncAt" class="text-xs text-neutral-400 hidden sm:block">
                {{ formatDate(tricount.lastSyncAt) }}
              </span>

              <!-- Delete button -->
              <button
                v-if="confirmingDelete !== tricount.tricountKey && !loadingTricount"
                @click="startDelete(tricount.tricountKey)"
                class="p-2 rounded-lg text-neutral-400 hover:text-red-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 opacity-0 group-hover:opacity-100 transition-all"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
                </svg>
              </button>

              <!-- Confirm -->
              <div v-else-if="confirmingDelete === tricount.tricountKey" class="flex items-center gap-1.5">
                <button
                  @click="cancelDelete"
                  class="px-2 py-1 text-xs font-medium rounded-lg text-neutral-600 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                  title="Annuler"
                >
                  ✕
                </button>
                <button
                  @click="confirmRemove(tricount.tricountKey)"
                  class="px-2 py-1 text-xs font-medium rounded-lg text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-500/10 hover:bg-amber-200 dark:hover:bg-amber-500/20 transition-colors"
                  title="Retirer de ma liste (les données serveur restent)"
                >
                  Retirer de la liste
                </button>
                <button
                  @click="confirmDelete(tricount.tricountKey)"
                  class="px-2 py-1 text-xs font-medium rounded-lg text-white bg-red-500 hover:bg-red-600 transition-colors"
                  title="Supprimer définitivement (y compris l'historique serveur)"
                >
                  Supprimer l'historique
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Empty state -->
      <div v-else class="text-center py-20">
        <div class="w-16 h-16 mx-auto mb-4 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center">
          <svg class="w-8 h-8 text-neutral-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/>
          </svg>
        </div>
        <h2 class="text-lg font-semibold text-neutral-900 dark:text-white mb-1">
          Aucun Tricount
        </h2>
        <p class="text-neutral-500 mb-6">
          Ajoutez votre premier tricount pour commencer
        </p>
        <router-link
          to="/add"
          class="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium text-white bg-neutral-900 dark:bg-white dark:text-neutral-900 hover:bg-neutral-800 dark:hover:bg-neutral-100 transition-colors"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
          </svg>
          Ajouter un Tricount
        </router-link>
      </div>

      <!-- Error -->
      <div v-if="tricountsStore.error" class="mt-4 p-4 rounded-lg bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 text-red-600 dark:text-red-400 text-sm">
        {{ tricountsStore.error }}
      </div>
    </main>

    <!-- Footer with info -->
    <footer class="max-w-2xl mx-auto px-4 py-8 border-t border-neutral-200 dark:border-neutral-800">
      <div class="space-y-6">
        <!-- Features -->
        <div>
          <h2 class="text-sm font-medium text-neutral-900 dark:text-white mb-1">✨ Ce que Tricountz ajoute</h2>
          <p class="text-xs text-neutral-400 mb-3">Fonctionne avec vos Tricounts existants, en parallèle de l'app officielle</p>
          <div class="grid grid-cols-2 gap-2 text-xs text-neutral-500">
            <div class="flex items-center gap-2">
              <span>📈</span>
              <span>Évolution des soldes</span>
            </div>
            <div class="flex items-center gap-2">
              <span>🔍</span>
              <span>Répartition détaillée</span>
            </div>
            <div class="flex items-center gap-2">
              <span>📜</span>
              <span>Historique d'audit</span>
            </div>
            <div class="flex items-center gap-2">
              <span>👤</span>
              <span>Vue par personne</span>
            </div>
            <div class="flex items-center gap-2">
              <span>📥</span>
              <span>Export Excel</span>
            </div>
          </div>
        </div>

        <!-- Privacy -->
        <div>
          <h2 class="text-sm font-medium text-neutral-900 dark:text-white mb-2">🔒 Confidentialité</h2>
          <p class="text-xs text-neutral-500 leading-relaxed">
            Tricount ne propose pas d'historique des modifications. Pour combler ce manque essentiel,
            vos données sont synchronisées quotidiennement. Accès sécurisé par code Tricount uniquement.
          </p>
          <p class="text-xs text-neutral-400 mt-2">
            <a href="https://github.com/TanguyGiton/tricountz" target="_blank" class="underline hover:text-neutral-600 dark:hover:text-neutral-300">
              Open source sur GitHub
            </a>
            · Supprimez vos données quand vous voulez (🗑️ → Supprimer l'historique)
          </p>
        </div>
      </div>
    </footer>
  </div>
</template>
