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

const STORAGE_KEY = 'tricountz_saved'

export const useTricountsStore = defineStore('tricounts', () => {
  // Liste des tricounts sauvegardés (localStorage)
  const savedTricounts = ref<SavedTricount[]>([])

  // Tricount actuellement sélectionné (données complètes)
  const currentTricount = ref<Tricount | null>(null)

  // États de chargement
  const loading = ref(false)
  const syncing = ref(false)
  const error = ref<string | null>(null)

  // Derniers changements détectés
  const lastChanges = ref<Change[]>([])

  // Cache local des tricounts complets
  const tricountCache = ref<Map<string, { data: Tricount; timestamp: number }>>(new Map())
  const CACHE_TTL = 5 * 60 * 1000 // 5 minutes

  // Computed
  const hasTricounts = computed(() => savedTricounts.value.length > 0)

  /**
   * Charge la liste depuis localStorage
   */
  function loadFromStorage(): SavedTricount[] {
    try {
      const stored = localStorage.getItem(STORAGE_KEY)
      return stored ? JSON.parse(stored) : []
    } catch {
      return []
    }
  }

  /**
   * Sauvegarde la liste dans localStorage
   */
  function saveToStorage() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(savedTricounts.value))
  }

  /**
   * Initialise le store depuis localStorage
   */
  function init() {
    if (savedTricounts.value.length > 0) return // Déjà initialisé
    savedTricounts.value = loadFromStorage()
  }

  /**
   * Ajoute un nouveau tricount par son code
   */
  async function addTricount(tricountKey: string): Promise<SavedTricount> {
    // Vérifier si déjà ajouté
    if (savedTricounts.value.some(t => t.tricountKey === tricountKey)) {
      throw new Error('Ce tricount est déjà ajouté')
    }

    loading.value = true
    error.value = null

    try {
      // Appel au backend pour récupérer les infos et créer le snapshot initial
      const response = await fetch('/api/addTricount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tricountKey }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Tricount introuvable')
      }

      const data = await response.json()

      // Ajouter à la liste locale
      const newTricount: SavedTricount = {
        tricountKey,
        name: data.name,
        currency: data.currency,
        participantsCount: data.participantsCount || 0,
        expensesCount: data.expensesCount || 0,
        addedAt: new Date().toISOString(),
        lastSyncAt: new Date().toISOString(),
      }

      savedTricounts.value.push(newTricount)
      saveToStorage()

      return newTricount
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Erreur lors de l\'ajout du tricount'
      throw err
    } finally {
      loading.value = false
    }
  }

  /**
   * Charge un tricount depuis le cache ou le backend
   */
  async function loadTricount(tricountKey: string, forceSync = false): Promise<Tricount | null> {
    // Vérifier que le tricount est dans notre liste locale
    const saved = savedTricounts.value.find(t => t.tricountKey === tricountKey)
    if (!saved) {
      error.value = 'Tricount non trouvé dans votre liste'
      return null
    }

    error.value = null

    // 1. Vérifier le cache d'abord
    const cached = tricountCache.value.get(tricountKey)
    const now = Date.now()

    if (cached && !forceSync && (now - cached.timestamp) < CACHE_TTL) {
      currentTricount.value = cached.data
      syncInBackground(tricountKey)
      return cached.data
    }

    // 2. Afficher les données existantes pendant le chargement
    if (cached) {
      currentTricount.value = cached.data
    }

    // 3. Charger depuis le backend
    loading.value = !cached
    syncing.value = true

    try {
      const response = await fetch('/api/syncTricount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tricountKey }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to load tricount')
      }

      const data = await response.json()

      // Stocker les changements détectés
      lastChanges.value = data.changes || []

      // Mettre à jour la liste locale
      saved.name = data.name
      saved.lastSyncAt = new Date().toISOString()
      saved.participantsCount = data.participantsCount || saved.participantsCount
      saved.expensesCount = data.expensesCount || saved.expensesCount
      saveToStorage()

      // Construire le tricount depuis les données du sync
      if (data.snapshot) {
        const tricount = data.snapshot.tricount as Tricount
        currentTricount.value = tricount
        tricountCache.value.set(tricountKey, { data: tricount, timestamp: now })
        return tricount
      }

      // Fallback: charger via l'API
      const { tricountApi } = await import('@/services/tricountApi')
      const tricount = await tricountApi.getTricountByCode(tricountKey)
      currentTricount.value = tricount
      tricountCache.value.set(tricountKey, { data: tricount, timestamp: now })

      return tricount
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Erreur lors du chargement'
      throw err
    } finally {
      loading.value = false
      syncing.value = false
    }
  }

  /**
   * Sync en arrière-plan sans bloquer l'UI
   */
  async function syncInBackground(tricountKey: string) {
    syncing.value = true
    try {
      const response = await fetch('/api/syncTricount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tricountKey }),
      })

      if (response.ok) {
        const data = await response.json()
        lastChanges.value = data.changes || []

        // Mettre à jour si on a de nouvelles données
        if (data.snapshot?.tricount && currentTricount.value) {
          const tricount = data.snapshot.tricount as Tricount
          currentTricount.value = tricount
          tricountCache.value.set(tricountKey, { data: tricount, timestamp: Date.now() })
        }

        // Mettre à jour la liste locale
        const saved = savedTricounts.value.find(t => t.tricountKey === tricountKey)
        if (saved) {
          saved.lastSyncAt = new Date().toISOString()
          saveToStorage()
        }
      }
    } catch (err) {
      console.error('Background sync failed:', err)
    } finally {
      syncing.value = false
    }
  }

  /**
   * Supprime un tricount de la liste locale
   */
  function removeTricount(tricountKey: string) {
    savedTricounts.value = savedTricounts.value.filter(t => t.tricountKey !== tricountKey)
    tricountCache.value.delete(tricountKey)
    saveToStorage()

    if (currentTricount.value) {
      const stillExists = savedTricounts.value.some(t => t.name === currentTricount.value?.title)
      if (!stillExists) {
        currentTricount.value = null
      }
    }
  }

  /**
   * Supprime définitivement un tricount (local + données serveur)
   * Cela supprime l'historique d'audit et les snapshots du serveur
   */
  async function deleteTricount(tricountKey: string) {
    loading.value = true
    error.value = null

    try {
      // Supprimer du serveur (historique, snapshots)
      const response = await fetch('/api/removeTricount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tricountKey }),
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error || 'Erreur lors de la suppression')
      }

      // Supprimer localement
      removeTricount(tricountKey)

    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Erreur lors de la suppression'
      throw err
    } finally {
      loading.value = false
    }
  }

  /**
   * Force le rafraîchissement du tricount actuel
   */
  async function refreshCurrentTricount() {
    if (!currentTricount.value) return

    const saved = savedTricounts.value.find(t => t.name === currentTricount.value?.title)
    if (saved) {
      await loadTricount(saved.tricountKey, true)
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
   * Récupère l'historique d'audit d'un tricount
   */
  async function getAuditHistory(tricountKey: string): Promise<AuditHistory> {
    // Vérifier que le tricount est dans notre liste
    if (!savedTricounts.value.some(t => t.tricountKey === tricountKey)) {
      return { tricountKey, totalChanges: 0, changes: [] }
    }

    try {
      const response = await fetch(`/api/getAuditHistory?tricountKey=${tricountKey}`)
      if (!response.ok) {
        throw new Error('Failed to get audit history')
      }
      return await response.json()
    } catch (err) {
      console.error('Failed to get audit history:', err)
      return { tricountKey, totalChanges: 0, changes: [] }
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
    tricountCache.value.clear()
    localStorage.removeItem(STORAGE_KEY)
  }

  return {
    // State
    savedTricounts,
    currentTricount,
    loading,
    syncing,
    error,
    lastChanges,

    // Computed
    hasTricounts,

    // Actions
    init,
    addTricount,
    loadTricount,
    removeTricount,
    deleteTricount,
    refreshCurrentTricount,
    clearCurrentTricount,
    reset,
    getAuditHistory,
  }
})
