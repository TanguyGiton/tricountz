/**
 * Service pour interagir avec l'API Tricount
 * Utilise les Firebase Cloud Functions comme proxy/backend
 */

// URL de l'API (toujours via le proxy Vite qui redirige vers Firebase Functions)
const API_BASE_URL = '/api/tricount'

export interface TricountUser {
  id: string
  uuid?: string
  email?: string
  name: string
  displayName?: string
  share?: number // Montant de la part (dans le contexte d'une allocation)
}

export interface Tricount {
  id: string
  uuid: string
  name: string
  title: string
  currency: string
  participants: TricountUser[]
  expenses?: Expense[]
  balances?: Balance[]
  created?: string
  lastActivityTimestamp?: string
}

export interface Expense {
  id: string
  uuid: string
  amount: number
  description: string
  paidBy: TricountUser
  paidFor: TricountUser[]
  date: string
  created?: string
  updated?: string
}

export interface Balance {
  user: TricountUser
  balance: number
}

export interface Session {
  authToken: string
  userId: string
  appInstallationId: string
}


interface RegistryResponse {
  Response: Array<{
    Registry?: {
      id: string
      uuid: string
      title: string
      currency: string
      created: string
      last_activity_timestamp?: string
      memberships: Array<{
        RegistryMembershipNonUser?: {
          uuid: string
          alias: {
            display_name: string
          }
        }
      }>
      all_registry_entry: Array<{
        RegistryEntry?: {
          id: string
          uuid: string
          description: string
          amount: {
            value: string
            currency: string
          }
          date: string
          created: string
          updated: string
          membership_owned: {
            RegistryMembershipNonUser?: {
              alias: {
                display_name: string
              }
            }
          }
          allocations: Array<{
            amount: {
              value: string
            }
            membership: {
              RegistryMembershipNonUser?: {
                alias: {
                  display_name: string
                }
              }
            }
          }>
        }
      }>
    }
  }>
}

class TricountApiService {
  private session: Session | null = null

  /**
   * Authentifie l'application via la Cloud Function
   * La Cloud Function génère la clé RSA et fait l'appel à l'API Tricount
   */
  async authenticate(): Promise<Session> {
    const response = await fetch('/api/authenticate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })

    if (!response.ok) {
      const errorText = await response.text()
      throw new Error(`Erreur d'authentification: ${response.status} - ${errorText}`)
    }

    const data = await response.json()

    if (!data.success || !data.authToken || !data.userId) {
      throw new Error('Réponse d\'authentification invalide')
    }

    this.session = {
      authToken: data.authToken,
      userId: data.userId,
      appInstallationId: data.appInstallationId,
    }

    // Sauvegarder la session
    localStorage.setItem('tricount_session', JSON.stringify(this.session))

    return this.session
  }

  /**
   * Charge la session depuis le localStorage
   */
  loadSession(): Session | null {
    const savedSession = localStorage.getItem('tricount_session')
    if (savedSession) {
      try {
        this.session = JSON.parse(savedSession)
        return this.session
      } catch {
        return null
      }
    }
    return null
  }

  /**
   * Construit les en-têtes HTTP avec l'authentification
   */
  private getAuthHeaders(): HeadersInit {
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
    }
    if (this.session?.authToken) {
      headers['X-Bunq-Client-Authentication'] = this.session.authToken
    }
    if (this.session?.appInstallationId) {
      headers['app-id'] = this.session.appInstallationId
    }
    return headers
  }

  /**
   * Effectue une requête HTTP authentifiée via le proxy
   */
  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const url = `${API_BASE_URL}${endpoint}`
    const response = await fetch(url, {
      ...options,
      headers: {
        ...this.getAuthHeaders(),
        ...options.headers,
      },
    })

    if (!response.ok) {
      const errorText = await response.text()
      let errorMessage = `Erreur HTTP: ${response.status}`
      try {
        const errorJson = JSON.parse(errorText)
        errorMessage = errorJson.message || errorMessage
      } catch {
        errorMessage = errorText || errorMessage
      }
      throw new Error(errorMessage)
    }

    return response.json()
  }

  /**
   * Récupère les informations d'un tricount par son code
   */
  async getTricountByCode(tricountKey: string): Promise<Tricount> {
    // S'assurer qu'on est authentifié
    if (!this.session) {
      const savedSession = this.loadSession()
      if (!savedSession) {
        await this.authenticate()
      }
    }

    if (!this.session) {
      throw new Error('Session non disponible')
    }

    const endpoint = `/v1/user/${this.session.userId}/registry?public_identifier_token=${tricountKey}`
    const registryResponse: RegistryResponse = await this.request(endpoint)

    const registryItem = registryResponse.Response[0]
    if (!registryItem?.Registry) {
      throw new Error('Tricount non trouvé')
    }

    const registry = registryItem.Registry

    // Convertir les participants
    // IMPORTANT: On utilise display_name comme ID car c'est ce qu'on a dans les allocations
    const participants: TricountUser[] = registry.memberships
      .map((membership) => {
        const member = membership.RegistryMembershipNonUser
        if (!member) return null
        return {
          id: member.alias.display_name, // Utiliser display_name comme ID pour correspondre aux dépenses
          name: member.alias.display_name,
          displayName: member.alias.display_name,
          uuid: member.uuid,
        } as TricountUser
      })
      .filter((p): p is TricountUser => p !== null)

    // Convertir les dépenses avec les allocations exactes
    const expenses: Expense[] = registry.all_registry_entry
      .map((entry) => {
        const regEntry = entry.RegistryEntry
        if (!regEntry) return null

        const paidByMember = regEntry.membership_owned.RegistryMembershipNonUser
        // Récupérer chaque allocation avec son montant exact
        const paidFor: TricountUser[] = regEntry.allocations
          .map((alloc) => {
            const member = alloc.membership.RegistryMembershipNonUser
            if (!member) return null
            return {
              id: member.alias.display_name,
              name: member.alias.display_name,
              displayName: member.alias.display_name,
              share: parseFloat(alloc.amount.value), // Montant exact de la part (négatif)
            } as TricountUser
          })
          .filter((p): p is TricountUser => p !== null)

        return {
          id: regEntry.id,
          uuid: regEntry.uuid,
          amount: parseFloat(regEntry.amount.value),
          description: regEntry.description,
          paidBy: paidByMember
            ? {
                id: paidByMember.alias.display_name,
                name: paidByMember.alias.display_name,
                displayName: paidByMember.alias.display_name,
              }
            : { id: 'unknown', name: 'Inconnu' },
          paidFor,
          date: regEntry.date,
          created: regEntry.created,
          updated: regEntry.updated,
        } as Expense
      })
      .filter((e): e is Expense => e !== null)

    // Calculer les soldes en utilisant les allocations exactes
    // Note: L'API Tricount renvoie des montants NÉGATIFS pour les dépenses
    const balances: Balance[] = participants.map((participant) => {
      let balance = 0
      for (const expense of expenses) {
        if (expense.paidBy.id === participant.id) {
          // A payé : on récupère sa part exacte dans les allocations
          const myAllocation = expense.paidFor.find((p) => p.id === participant.id)
          const myShare = myAllocation?.share ?? 0
          // Avec un montant négatif: balance -= (amount - myShare) pour augmenter
          balance -= expense.amount - myShare
        } else {
          // Bénéficiaire : on récupère sa part exacte
          const myAllocation = expense.paidFor.find((p) => p.id === participant.id)
          if (myAllocation?.share !== undefined) {
            // Avec un montant négatif: balance += share (share est déjà négatif)
            balance += myAllocation.share
          }
        }
      }
      return { user: participant, balance }
    })

    const tricount: Tricount = {
      id: registry.id,
      uuid: registry.uuid,
      name: registry.title,
      title: registry.title,
      currency: registry.currency,
      participants,
      expenses,
      balances,
      created: registry.created,
      lastActivityTimestamp: registry.last_activity_timestamp,
    }

    return tricount
  }

  /**
   * Déconnexion
   */
  logout() {
    this.session = null
    localStorage.removeItem('tricount_session')
  }

  /**
   * Récupère la session actuelle
   */
  getSession(): Session | null {
    return this.session
  }
}

export const tricountApi = new TricountApiService()
