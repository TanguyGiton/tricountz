import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { tricountApi } from '../tricountApi'

// Mock fetch
const mockFetch = vi.fn()
global.fetch = mockFetch

// Mock localStorage
const localStorageMock = {
  store: {} as Record<string, string>,
  getItem: vi.fn((key: string) => localStorageMock.store[key] || null),
  setItem: vi.fn((key: string, value: string) => {
    localStorageMock.store[key] = value
  }),
  removeItem: vi.fn((key: string) => {
    delete localStorageMock.store[key]
  }),
  clear: vi.fn(() => {
    localStorageMock.store = {}
  }),
}
Object.defineProperty(global, 'localStorage', { value: localStorageMock })

describe('tricountApi', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorageMock.clear()
    tricountApi.logout() // Reset session
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('authenticate', () => {
    it('should authenticate successfully', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          success: true,
          authToken: 'test-token-123',
          userId: '12345',
          appInstallationId: 'app-id-456',
        }),
      })

      const session = await tricountApi.authenticate()

      expect(session.authToken).toBe('test-token-123')
      expect(session.userId).toBe('12345')
      expect(session.appInstallationId).toBe('app-id-456')
      expect(mockFetch).toHaveBeenCalledWith('/api/authenticate', expect.any(Object))
    })

    it('should throw error on authentication failure', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: () => Promise.resolve('Unauthorized'),
      })

      await expect(tricountApi.authenticate()).rejects.toThrow()
    })

    it('should save session to localStorage', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          success: true,
          authToken: 'test-token',
          userId: '123',
          appInstallationId: 'app-123',
        }),
      })

      await tricountApi.authenticate()

      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        'tricount_session',
        expect.stringContaining('test-token')
      )
    })
  })

  describe('loadSession', () => {
    it('should load session from localStorage', () => {
      const savedSession = {
        authToken: 'saved-token',
        userId: '999',
        appInstallationId: 'saved-app-id',
      }
      localStorageMock.store['tricount_session'] = JSON.stringify(savedSession)

      const session = tricountApi.loadSession()

      expect(session).toEqual(savedSession)
    })

    it('should return null if no saved session', () => {
      const session = tricountApi.loadSession()
      expect(session).toBeNull()
    })

    it('should return null on invalid JSON', () => {
      localStorageMock.store['tricount_session'] = 'invalid-json'

      const session = tricountApi.loadSession()
      expect(session).toBeNull()
    })
  })

  describe('logout', () => {
    it('should clear session', async () => {
      // First authenticate
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          success: true,
          authToken: 'token',
          userId: '123',
          appInstallationId: 'app-123',
        }),
      })
      await tricountApi.authenticate()

      // Then logout
      tricountApi.logout()

      expect(tricountApi.getSession()).toBeNull()
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('tricount_session')
    })
  })

  describe('getTricountByCode', () => {
    it('should fetch tricount data', async () => {
      // Mock authenticate first
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          success: true,
          authToken: 'token',
          userId: '123',
          appInstallationId: 'app-123',
        }),
      })

      // Mock tricount fetch
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          Response: [{
            Registry: {
              id: '1',
              uuid: 'test-uuid',
              title: 'Test Tricount',
              currency: 'EUR',
              created: '2024-01-01',
              memberships: [
                {
                  RegistryMembershipNonUser: {
                    uuid: 'member-1',
                    alias: { display_name: 'Alice' },
                  },
                },
                {
                  RegistryMembershipNonUser: {
                    uuid: 'member-2',
                    alias: { display_name: 'Bob' },
                  },
                },
              ],
              all_registry_entry: [
                {
                  RegistryEntry: {
                    id: 'expense-1',
                    uuid: 'expense-uuid-1',
                    description: 'Restaurant',
                    amount: { value: '50.00', currency: 'EUR' },
                    date: '2024-01-15',
                    created: '2024-01-15T12:00:00Z',
                    updated: '2024-01-15T12:00:00Z',
                    membership_owned: {
                      RegistryMembershipNonUser: {
                        alias: { display_name: 'Alice' },
                      },
                    },
                    allocations: [
                      {
                        amount: { value: '25.00' },
                        membership: {
                          RegistryMembershipNonUser: {
                            alias: { display_name: 'Alice' },
                          },
                        },
                      },
                      {
                        amount: { value: '25.00' },
                        membership: {
                          RegistryMembershipNonUser: {
                            alias: { display_name: 'Bob' },
                          },
                        },
                      },
                    ],
                  },
                },
              ],
            },
          }],
        }),
      })

      const tricount = await tricountApi.getTricountByCode('test-key')

      expect(tricount.title).toBe('Test Tricount')
      expect(tricount.currency).toBe('EUR')
      expect(tricount.participants).toHaveLength(2)
      expect(tricount.expenses).toHaveLength(1)
      expect(tricount.expenses?.[0]?.description).toBe('Restaurant')
      expect(tricount.expenses?.[0]?.amount).toBe(50)
    })

    it('should throw error if tricount not found', async () => {
      // Mock authenticate
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          success: true,
          authToken: 'token',
          userId: '123',
          appInstallationId: 'app-123',
        }),
      })

      // Mock empty response
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          Response: [{}],
        }),
      })

      await expect(tricountApi.getTricountByCode('invalid')).rejects.toThrow('Tricount non trouvé')
    })
  })

  describe('getSession', () => {
    it('should return current session after authentication', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          success: true,
          authToken: 'token',
          userId: '123',
          appInstallationId: 'app-123',
        }),
      })

      await tricountApi.authenticate()
      const session = tricountApi.getSession()

      expect(session).not.toBeNull()
      expect(session?.authToken).toBe('token')
    })

    it('should return null when not authenticated', () => {
      const session = tricountApi.getSession()
      expect(session).toBeNull()
    })
  })
})

