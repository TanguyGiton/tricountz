import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      redirect: '/tricounts',
    },
    {
      path: '/login',
      name: 'login',
      component: () => import('../views/LoginView.vue'),
      meta: { requiresAuth: false },
    },
    {
      path: '/tricounts',
      name: 'tricounts',
      component: () => import('../views/TricountsView.vue'),
      meta: { requiresAuth: true },
    },
  ],
})

// Garde de navigation pour protéger les routes authentifiées
router.beforeEach((to, from, next) => {
  const authStore = useAuthStore()

  // Initialiser le store si ce n'est pas déjà fait
  if (!authStore.tricount) {
    authStore.init()
  }

  if (to.meta.requiresAuth && !authStore.isAuthenticated) {
    next('/login')
  } else if (to.path === '/login' && authStore.isAuthenticated) {
    next('/tricounts')
  } else {
    next()
  }
})

export default router
