<script setup lang="ts">
import { onMounted } from 'vue'
import { RouterView } from 'vue-router'
import { useTricountsStore } from '@/stores/tricounts'
import { useThemeStore } from '@/stores/theme'

const tricountsStore = useTricountsStore()
const themeStore = useThemeStore()

onMounted(() => {
  // Initialiser le thème
  themeStore.init()
  // Charger la liste des tricounts au démarrage
  tricountsStore.init()
})
</script>

<template>
  <RouterView />
</template>
