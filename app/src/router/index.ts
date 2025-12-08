import { createRouter, createWebHistory } from 'vue-router'
import { useTricountsStore } from '@/stores/tricounts'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      redirect: '/tricounts',
    },
    {
      path: '/add',
      name: 'add',
      component: () => import('../views/LoginView.vue'),
    },
    {
      path: '/tricounts',
      name: 'tricounts',
      component: () => import('../views/TricountsView.vue'),
    },
    {
      path: '/tricount/:key',
      name: 'tricount-detail',
      component: () => import('../views/TricountDetailView.vue'),
    },
    {
      path: '/tricount/:key/history',
      name: 'tricount-history',
      component: () => import('../views/AuditHistoryView.vue'),
    },
  ],
})

// Initialiser le store au démarrage
router.beforeEach((to, _from, next) => {
  const tricountsStore = useTricountsStore()

  // S'assurer que le store est initialisé
  if (!tricountsStore.hasTricounts) {
    tricountsStore.init()
  }

  next()
})

export default router
