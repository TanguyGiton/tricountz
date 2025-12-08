<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useTricountsStore } from '@/stores/tricounts'
import { useThemeStore } from '@/stores/theme'
import { useRouter } from 'vue-router'
import ThemeToggle from '@/components/ThemeToggle.vue'

const tricountsStore = useTricountsStore()
const themeStore = useThemeStore()
const router = useRouter()

const tricountKey = ref('')
const showError = ref(false)

onMounted(() => themeStore.init())

// Extrait le code Tricount d'une URL ou retourne la valeur telle quelle
function extractTricountCode(input: string): string {
  const trimmed = input.trim()

  // Patterns pour les URLs Tricount
  // https://tricount.com/CODE ou https://tricount.com/fr/CODE etc.
  // Le code est la dernière partie de l'URL (après le dernier /)
  const urlMatch = trimmed.match(/(?:https?:\/\/)?(?:www\.)?tricount\.com(?:\/[a-z]{2})?\/([a-zA-Z0-9_-]+)/i)
  if (urlMatch?.[1]) {
    return urlMatch[1]
  }

  // Si c'est une URL mais le pattern n'a pas matché, prendre la dernière partie
  if (trimmed.includes('tricount.com')) {
    const parts = trimmed.split('/').filter(p => p && !p.includes('tricount.com') && p.length > 2)
    const lastPart = parts[parts.length - 1]
    if (lastPart) {
      return lastPart
    }
  }

  // Sinon retourner tel quel (c'est déjà un code)
  return trimmed
}

async function handleSubmit() {
  showError.value = false
  if (!tricountKey.value.trim()) {
    showError.value = true
    return
  }
  try {
    const code = extractTricountCode(tricountKey.value)
    await tricountsStore.addTricount(code)
    router.push('/tricounts')
  } catch {
    showError.value = true
  }
}
</script>

<template>
  <div class="min-h-screen bg-neutral-50 dark:bg-neutral-950 flex flex-col">
    <!-- Header -->
    <header class="p-4 flex justify-end">
      <ThemeToggle />
    </header>

    <!-- Content -->
    <main class="flex-1 flex items-center justify-center px-4 pb-20">
      <div class="w-full max-w-sm">
        <!-- Logo -->
        <div class="text-center mb-8">
          <div class="w-12 h-12 mx-auto mb-4 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-600 flex items-center justify-center">
            <svg class="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z"/>
            </svg>
          </div>
          <h1 class="text-xl font-semibold text-neutral-900 dark:text-white">
            Ajouter un Tricount
          </h1>
          <p class="mt-1 text-sm text-neutral-500">
            Entrez le code pour synchroniser
          </p>
        </div>

        <!-- Form -->
        <form @submit.prevent="handleSubmit" class="space-y-4">
          <div>
            <label for="code" class="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
              Code ou lien Tricount
            </label>
            <input
              id="code"
              v-model="tricountKey"
              type="text"
              placeholder="https://tricount.com/... ou code"
              :disabled="tricountsStore.loading"
              autocomplete="off"
              autofocus
              class="w-full px-4 py-2.5 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all disabled:opacity-50"
            />
            <p class="mt-1.5 text-xs text-neutral-400">
              💡 Collez le lien de partage ou le code. Dans l'app Tricount : Menu → Partager → Copier le lien
            </p>
          </div>

          <!-- Error -->
          <div
            v-if="showError || tricountsStore.error"
            class="p-3 rounded-lg bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20"
          >
            <p class="text-sm text-red-600 dark:text-red-400">
              {{ tricountsStore.error || 'Code invalide. Vérifiez et réessayez.' }}
            </p>
          </div>

          <button
            type="submit"
            :disabled="tricountsStore.loading || !tricountKey.trim()"
            class="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium text-white bg-neutral-900 dark:bg-white dark:text-neutral-900 hover:bg-neutral-800 dark:hover:bg-neutral-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <svg v-if="tricountsStore.loading" class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"/>
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"/>
            </svg>
            <span v-if="tricountsStore.loading">Chargement...</span>
            <span v-else>Ajouter</span>
          </button>
        </form>

        <!-- Back link -->
        <div v-if="tricountsStore.hasTricounts" class="mt-6 text-center">
          <router-link to="/tricounts" class="text-sm text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300 transition-colors">
            ← Retour à mes Tricounts
          </router-link>
        </div>

        <!-- Features & Privacy Info -->
        <div class="mt-10 pt-8 border-t border-neutral-200 dark:border-neutral-800 space-y-6">
          <!-- Features -->
          <div>
            <h2 class="text-sm font-medium text-neutral-900 dark:text-white mb-1">✨ Fonctionnalités exclusives</h2>
            <p class="text-xs text-neutral-400 mb-3">Fonctionne avec vos Tricounts existants, en parallèle de l'app officielle</p>
            <ul class="text-xs text-neutral-500 space-y-1.5">
              <li class="flex items-start gap-2">
                <span class="text-indigo-500">📈</span>
                <span>Graphique d'évolution des soldes dans le temps</span>
              </li>
              <li class="flex items-start gap-2">
                <span class="text-indigo-500">🔍</span>
                <span>Répartition détaillée de chaque dépense</span>
              </li>
              <li class="flex items-start gap-2">
                <span class="text-indigo-500">📜</span>
                <span>Historique d'audit complet des modifications</span>
              </li>
              <li class="flex items-start gap-2">
                <span class="text-indigo-500">👤</span>
                <span>Vue personnalisée par participant</span>
              </li>
              <li class="flex items-start gap-2">
                <span class="text-indigo-500">📥</span>
                <span>Export Excel de toutes les dépenses</span>
              </li>
            </ul>
          </div>

          <!-- Privacy -->
          <div>
            <h2 class="text-sm font-medium text-neutral-900 dark:text-white mb-3">🔒 Confidentialité</h2>
            <p class="text-xs text-neutral-500 leading-relaxed">
              Tricount ne propose pas d'historique des modifications, une fonctionnalité essentielle pour des finances partagées.
              Pour combler ce manque, vos données sont synchronisées quotidiennement sur nos serveurs afin de détecter chaque changement.
              Vos données restent sécurisées et accessibles uniquement avec le code Tricount.
            </p>
            <p class="text-xs text-neutral-400 mt-2">
              <a href="https://github.com/TanguyGiton/tricountz" target="_blank" class="underline hover:text-neutral-600 dark:hover:text-neutral-300">
                Open source sur GitHub
              </a>
              · Supprimez vos données quand vous voulez
            </p>
          </div>
        </div>
      </div>
    </main>
  </div>
</template>
