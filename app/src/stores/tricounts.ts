import { ref, computed } from 'vue'
import { defineStore } from 'pinia'
import type { Tricount } from '@/services/tricountApi'

export interface SavedTricount {
  tricountKey: string
  name: string
  currency: string
  participantsCount: number
  expensesCount: number
  addedAt?: string
  lastSyncAt?: string
  syncEnabled?: boolean
}

export interface Change {
  id: string
  type: string
  timestamp: string
  tricountKey: string
  description: string
  details: {
    expenseId?: string
    expenseDescription?: string
    before?: Record<string, unknown>
    after?: Record<string, unknown>
    participantId?: string
    participantName?: string
    field?: string
  }
}

export interface AuditHistory {
  tricountKey: string
  name?: string
  lastSyncAt?: string
  totalChanges: number
  changes: Change[]
}

export const useTricountsStore = defineStore('tricounts', () => {
  // Liste des tricounts sauvegardés
  const savedTricounts = ref<SavedTricount[]>([])

  // Tricount actuellement sélectionné (données complètes)
  const currentTricount = ref<Tricount | null>(null)

  // État de chargement
  const loading = ref(false)
  const error = ref<string | null>(null)

  // Derniers changements détectés
  const lastChanges = ref<Change[]>([])

  // Computed
  const hasTricounts = computed(() => savedTricounts.value.length > 0)

  /**
   * Initialise le store en chargeant la liste depuis le backend
   */
  async function init() {
    try {
      const response = await fetch('/api/listTricounts')
      if (response.ok) {
        const data = await response.json()
        savedTricounts.value = data.tricounts || []
      }
    } catch (err) {
      console.error('Failed to load tricounts:', err)
    }
  }

  /**
   * Ajoute un nouveau tricount par son code
   */
  async function addTricount(tricountKey: string): Promise<SavedTricount> {
    loading.value = true
    error.value = null

    try {
      const response = await fetch('/api/addTricount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tricountKey }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to add tricount')
      }

      const data = await response.json()

      // Recharger la liste
      await init()

      // Charger le tricount complet
      await loadTricount(tricountKey)

      return {
        tricountKey,
        name: data.name,
        currency: data.currency,
        participantsCount: 0,
        expensesCount: 0,
      }
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Erreur lors de l\'ajout du tricount'
      throw err
    } finally {
      loading.value = false
    }
  }

  /**
   * Synchronise et charge un tricount
   */
  async function loadTricount(tricountKey: string): Promise<Tricount | null> {
    loading.value = true
    error.value = null

    try {
      // Synchroniser via le backend (détecte les changements)
      const syncResponse = await fetch('/api/syncTricount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tricountKey }),
      })

      if (!syncResponse.ok) {
        const errorData = await syncResponse.json()
        throw new Error(errorData.error || 'Failed to sync tricount')
      }

      const syncData = await syncResponse.json()

      // Stocker les changements détectés
      lastChanges.value = syncData.changes || []

      // Mettre à jour la liste locale
      const saved = savedTricounts.value.find(t => t.tricountKey === tricountKey)
      if (saved) {
        saved.name = syncData.name
        saved.lastSyncAt = new Date().toISOString()
      }

      // Récupérer les données complètes du tricount via le proxy
      // Le syncTricount retourne déjà les infos de base, on peut les utiliser
      // ou faire un appel supplémentaire si on a besoin des détails

      // Pour avoir toutes les données, on utilise le snapshot stocké
      // mais pour simplifier, on va utiliser le tricountApi standard
      const { tricountApi } = await import('@/services/tricountApi')
      const tricount = await tricountApi.getTricountByCode(tricountKey)
      currentTricount.value = tricount

      return tricount
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Erreur lors du chargement'
      throw err
    } finally {
      loading.value = false
    }
  }

  /**
   * Supprime un tricount de la surveillance
   */
  async function removeTricount(tricountKey: string) {
    try {
      await fetch('/api/removeTricount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tricountKey }),
      })

      savedTricounts.value = savedTricounts.value.filter(t => t.tricountKey !== tricountKey)

      if (currentTricount.value && savedTricounts.value.find(t => t.name === currentTricount.value?.title) === undefined) {
        currentTricount.value = null
      }
    } catch (err) {
      console.error('Failed to remove tricount:', err)
    }
  }

  /**
   * Rafraîchit le tricount actuel
   */
  async function refreshCurrentTricount() {
    if (!currentTricount.value) return

    const saved = savedTricounts.value.find(t => t.name === currentTricount.value?.title)
    if (saved) {
      await loadTricount(saved.tricountKey)
    }
  }

  /**
   * Désélectionne le tricount actuel
   */
  function clearCurrentTricount() {
    currentTricount.value = null
    lastChanges.value = []
  }

  /**
   * Récupère l'historique d'audit d'un tricount depuis le backend
   */
  async function getAuditHistory(tricountKey: string): Promise<AuditHistory> {
    try {
      const response = await fetch(`/api/getAuditHistory?tricountKey=${tricountKey}`)
      if (!response.ok) {
        throw new Error('Failed to get audit history')
      }
      return await response.json()
    } catch (err) {
      console.error('Failed to get audit history:', err)
      return {
        tricountKey,
        totalChanges: 0,
        changes: [],
      }
    }
  }

  /**
   * Réinitialise tout
   */
  function reset() {
    savedTricounts.value = []
    currentTricount.value = null
    error.value = null
    lastChanges.value = []
  }

  return {
    // State
    savedTricounts,
    currentTricount,
    loading,
    error,
    lastChanges,

    // Computed
    hasTricounts,

    // Actions
    init,
    addTricount,
    loadTricount,
    removeTricount,
    refreshCurrentTricount,
    clearCurrentTricount,
    reset,
    getAuditHistory,
  }
})
