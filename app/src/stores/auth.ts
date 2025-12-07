import { ref, computed } from 'vue'
import { defineStore } from 'pinia'
import { tricountApi, type Tricount } from '@/services/tricountApi'
import router from '@/router'

export const useAuthStore = defineStore('auth', () => {
  const tricount = ref<Tricount | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  const isAuthenticated = computed(() => !!tricount.value)

  /**
   * Initialise le store depuis le localStorage
   */
  function init() {
    const savedSession = tricountApi.loadSession()
    if (savedSession) {
      // La session est chargée, mais on ne charge pas le tricount automatiquement
      // L'utilisateur devra entrer le code à nouveau
    }
  }

  /**
   * Connexion avec un code Tricount
   */
  async function loginWithCode(tricountKey: string) {
    loading.value = true
    error.value = null

    try {
      // Authentifier l'application si nécessaire
      const session = tricountApi.getSession() || tricountApi.loadSession()
      if (!session) {
        await tricountApi.authenticate()
      }

      // Récupérer les informations du tricount
      const tricountData = await tricountApi.getTricountByCode(tricountKey)
      tricount.value = tricountData

      // Sauvegarder le code du tricount
      localStorage.setItem('tricount_key', tricountKey)

      router.push('/tricounts')
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : 'Erreur lors de la connexion'
      throw err
    } finally {
      loading.value = false
    }
  }

  /**
   * Déconnexion
   */
  function logout() {
    tricountApi.logout()
    tricount.value = null
    error.value = null
    localStorage.removeItem('tricount_key')
    router.push('/login')
  }

  /**
   * Charge le tricount depuis le code sauvegardé
   */
  async function loadTricountFromSavedCode() {
    const savedKey = localStorage.getItem('tricount_key')
    if (savedKey && !tricount.value) {
      try {
        await loginWithCode(savedKey)
      } catch {
        // Si le chargement échoue, on supprime le code sauvegardé
        localStorage.removeItem('tricount_key')
      }
    }
  }

  return {
    tricount,
    loading,
    error,
    isAuthenticated,
    init,
    loginWithCode,
    logout,
    loadTricountFromSavedCode,
  }
})
