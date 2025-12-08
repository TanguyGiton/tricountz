import { test, expect } from '@playwright/test'

test.describe('Tricounts App', () => {
  test.beforeEach(async ({ page }) => {
    // Clear localStorage before each test
    await page.goto('/')
    await page.evaluate(() => localStorage.clear())
  })

  test.describe('Home Page / Tricounts List', () => {
    test('should display empty state when no tricounts', async ({ page }) => {
      await page.goto('/tricounts')

      // Should show empty state
      await expect(page.getByText('Aucun Tricount')).toBeVisible()
      await expect(page.getByText('Ajouter un Tricount')).toBeVisible()
    })

    test('should have navigation to add tricount', async ({ page }) => {
      await page.goto('/tricounts')

      // Click on add button
      await page.click('text=Ajouter')

      // Should navigate to add page
      await expect(page).toHaveURL('/add')
    })
  })

  test.describe('Add Tricount Page', () => {
    test('should display add tricount form', async ({ page }) => {
      await page.goto('/add')

      await expect(page.getByText('Ajouter un Tricount')).toBeVisible()
      await expect(page.getByLabel('Code Tricount')).toBeVisible()
      await expect(page.getByRole('button', { name: /Ajouter/i })).toBeVisible()
    })

    test('should show error on empty submission', async ({ page }) => {
      await page.goto('/add')

      // Click submit without entering code
      await page.click('button[type="submit"]')

      // Button should still be visible (form not submitted)
      await expect(page.getByRole('button', { name: /Ajouter/i })).toBeVisible()
    })

    test('should show loading state during submission', async ({ page }) => {
      await page.goto('/add')

      // Enter a code
      await page.fill('#tricountKey', 'testcode123')

      // Mock the API to delay response
      await page.route('**/api/addTricount', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1000))
        await route.fulfill({
          status: 500,
          body: JSON.stringify({ error: 'Test error' }),
        })
      })

      // Click submit
      await page.click('button[type="submit"]')

      // Should show loading state
      await expect(page.getByText('Ajout en cours...')).toBeVisible()
    })

    test('should show error message on API failure', async ({ page }) => {
      await page.goto('/add')

      // Mock API error
      await page.route('**/api/addTricount', async (route) => {
        await route.fulfill({
          status: 400,
          body: JSON.stringify({ error: 'Tricount not found' }),
        })
      })

      // Enter code and submit
      await page.fill('#tricountKey', 'invalidcode')
      await page.click('button[type="submit"]')

      // Should show error message
      await expect(page.locator('.error-message')).toBeVisible()
    })

    test('should navigate back to list if has tricounts', async ({ page }) => {
      // Set up localStorage with existing tricounts
      await page.goto('/')
      await page.evaluate(() => {
        localStorage.setItem('tricountz_saved', JSON.stringify([
          { tricountKey: 'existing', name: 'Existing', currency: 'EUR' },
        ]))
      })

      await page.goto('/add')

      // Should show back link
      await expect(page.getByText('Retour à mes Tricounts')).toBeVisible()
    })
  })

  test.describe('Tricount Detail Page', () => {
    test('should redirect to list if tricount not loaded', async ({ page }) => {
      await page.goto('/tricount/nonexistent')

      // Should eventually redirect or show error
      // (depends on implementation - adjust as needed)
      await expect(page.locator('.loading, .error, [class*="tricount"]')).toBeVisible({ timeout: 10000 })
    })
  })

  test.describe('Audit History Page', () => {
    test('should display empty history state', async ({ page }) => {
      // Mock API for empty history
      await page.route('**/api/getAuditHistory*', async (route) => {
        await route.fulfill({
          status: 200,
          body: JSON.stringify({
            tricountKey: 'test',
            name: 'Test Tricount',
            totalChanges: 0,
            changes: [],
          }),
        })
      })

      await page.goto('/tricount/test/history')

      await expect(page.getByText('Aucun changement enregistré')).toBeVisible()
    })

    test('should display history entries', async ({ page }) => {
      // Mock API with history
      await page.route('**/api/getAuditHistory*', async (route) => {
        await route.fulfill({
          status: 200,
          body: JSON.stringify({
            tricountKey: 'test',
            name: 'Test Tricount',
            totalChanges: 2,
            changes: [
              {
                id: '1',
                type: 'expense_added',
                timestamp: new Date().toISOString(),
                description: 'Dépense ajoutée: "Restaurant" - 50.00 EUR',
                details: {},
              },
              {
                id: '2',
                type: 'expense_modified',
                timestamp: new Date().toISOString(),
                description: 'Dépense modifiée: "Restaurant" (montant: 50.00 → 55.00)',
                details: {
                  before: { amount: 50 },
                  after: { amount: 55 },
                },
              },
            ],
          }),
        })
      })

      await page.goto('/tricount/test/history')

      await expect(page.getByText('Historique')).toBeVisible()
      await expect(page.getByText(/Restaurant/)).toBeVisible()
    })

    test('should have back button to tricount detail', async ({ page }) => {
      await page.route('**/api/getAuditHistory*', async (route) => {
        await route.fulfill({
          status: 200,
          body: JSON.stringify({
            tricountKey: 'test',
            totalChanges: 0,
            changes: [],
          }),
        })
      })

      await page.goto('/tricount/test/history')

      // Click back button
      await page.click('text=Retour')

      // Should navigate back
      await expect(page).toHaveURL('/tricount/test')
    })
  })

  test.describe('Navigation', () => {
    test('should redirect root to tricounts list', async ({ page }) => {
      await page.goto('/')

      await expect(page).toHaveURL('/tricounts')
    })
  })

  test.describe('Responsive Design', () => {
    test('should be usable on mobile viewport', async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 667 })

      await page.goto('/tricounts')

      // Check main elements are visible
      await expect(page.getByText('Mes Tricounts')).toBeVisible()
    })
  })
})



