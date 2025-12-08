import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useTricountsStore } from '../tricounts'

// Mock fetch
const mockFetch = vi.fn()
global.fetch = mockFetch

describe('tricounts store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
  })

  describe('init', () => {
    it('should load tricounts from backend on init', async () => {
      const mockTricounts = [
        { tricountKey: 'abc123', name: 'Vacances', currency: 'EUR' },
        { tricountKey: 'def456', name: 'Coloc', currency: 'EUR' },
      ]

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ tricounts: mockTricounts }),
      })

      const store = useTricountsStore()
      await store.init()

      expect(mockFetch).toHaveBeenCalledWith('/api/listTricounts')
      expect(store.savedTricounts).toEqual(mockTricounts)
    })

    it('should handle empty list', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ tricounts: [] }),
      })

      const store = useTricountsStore()
      await store.init()

      expect(store.savedTricounts).toEqual([])
      expect(store.hasTricounts).toBe(false)
    })

    it('should handle fetch error gracefully', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network error'))

      const store = useTricountsStore()
      await store.init()

      expect(store.savedTricounts).toEqual([])
    })
  })

  describe('addTricount', () => {
    it('should add a tricount successfully', async () => {
      // Mock addTricount endpoint
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          success: true,
          tricountKey: 'xyz789',
          name: 'New Tricount',
          currency: 'EUR',
        }),
      })

      // Mock listTricounts for init after add
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          tricounts: [{ tricountKey: 'xyz789', name: 'New Tricount', currency: 'EUR' }],
        }),
      })

      // Mock syncTricount for loadTricount
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          success: true,
          name: 'New Tricount',
          changes: [],
        }),
      })

      const store = useTricountsStore()

      // Mock tricountApi.getTricountByCode
      vi.doMock('@/services/tricountApi', () => ({
        tricountApi: {
          getTricountByCode: vi.fn().mockResolvedValue({
            id: '1',
            uuid: 'xyz789',
            title: 'New Tricount',
            currency: 'EUR',
            participants: [],
            expenses: [],
          }),
        },
      }))

      const result = await store.addTricount('xyz789')

      expect(result.tricountKey).toBe('xyz789')
      expect(result.name).toBe('New Tricount')
      expect(mockFetch).toHaveBeenCalledWith('/api/addTricount', expect.any(Object))
    })

    it('should throw error on failed add', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        json: () => Promise.resolve({ error: 'Tricount not found' }),
      })

      const store = useTricountsStore()

      await expect(store.addTricount('invalid')).rejects.toThrow('Tricount not found')
      expect(store.error).toBe('Tricount not found')
    })
  })

  describe('removeTricount', () => {
    it('should remove a tricount', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ success: true }),
      })

      const store = useTricountsStore()
      store.savedTricounts = [
        { tricountKey: 'abc123', name: 'Test', currency: 'EUR', participantsCount: 0, expensesCount: 0 },
      ]

      await store.removeTricount('abc123')

      expect(store.savedTricounts).toEqual([])
      expect(mockFetch).toHaveBeenCalledWith('/api/removeTricount', expect.any(Object))
    })
  })

  describe('getAuditHistory', () => {
    it('should fetch audit history from backend', async () => {
      const mockHistory = {
        tricountKey: 'abc123',
        name: 'Test',
        totalChanges: 2,
        changes: [
          { id: '1', type: 'expense_added', description: 'Test expense' },
          { id: '2', type: 'expense_modified', description: 'Modified expense' },
        ],
      }

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(mockHistory),
      })

      const store = useTricountsStore()
      const history = await store.getAuditHistory('abc123')

      expect(history).toEqual(mockHistory)
      expect(mockFetch).toHaveBeenCalledWith('/api/getAuditHistory?tricountKey=abc123')
    })

    it('should return empty history on error', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network error'))

      const store = useTricountsStore()
      const history = await store.getAuditHistory('abc123')

      expect(history.changes).toEqual([])
      expect(history.totalChanges).toBe(0)
    })
  })

  describe('computed', () => {
    it('hasTricounts should return true when there are tricounts', () => {
      const store = useTricountsStore()
      store.savedTricounts = [
        { tricountKey: 'abc', name: 'Test', currency: 'EUR', participantsCount: 0, expensesCount: 0 },
      ]

      expect(store.hasTricounts).toBe(true)
    })

    it('hasTricounts should return false when empty', () => {
      const store = useTricountsStore()
      store.savedTricounts = []

      expect(store.hasTricounts).toBe(false)
    })
  })

  describe('reset', () => {
    it('should reset all state', () => {
      const store = useTricountsStore()
      store.savedTricounts = [{ tricountKey: 'abc', name: 'Test', currency: 'EUR', participantsCount: 0, expensesCount: 0 }]
      store.currentTricount = { id: '1', uuid: 'abc', title: 'Test', name: 'Test', currency: 'EUR', participants: [] }
      store.error = 'Some error'
      store.lastChanges = [{ id: '1', type: 'expense_added', timestamp: '', tricountKey: '', description: '', details: {} }]

      store.reset()

      expect(store.savedTricounts).toEqual([])
      expect(store.currentTricount).toBeNull()
      expect(store.error).toBeNull()
      expect(store.lastChanges).toEqual([])
    })
  })
})



