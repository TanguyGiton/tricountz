<script setup lang="ts">
import { ref } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { useRouter } from 'vue-router'

const authStore = useAuthStore()
const router = useRouter()

const tricountKey = ref('')
const showError = ref(false)

async function handleLogin() {
  showError.value = false

  if (!tricountKey.value.trim()) {
    showError.value = true
    return
  }

  try {
    await authStore.loginWithCode(tricountKey.value.trim())
  } catch (error) {
    showError.value = true
  }
}
</script>

<template>
  <div class="login-container">
    <div class="login-card">
      <h1>Accéder à un Tricount</h1>
      <p class="subtitle">Entrez le code de votre Tricount pour y accéder</p>
      <form @submit.prevent="handleLogin">
        <div class="form-group">
          <label for="tricountKey">Code Tricount</label>
          <input
            id="tricountKey"
            v-model="tricountKey"
            type="text"
            required
            placeholder="Ex: aBcDeFgHiJkLmNoPq"
            :disabled="authStore.loading"
            autocomplete="off"
            autofocus
          />
          <small class="hint">Le code se trouve dans l'URL ou l'application Tricount</small>
        </div>

        <div v-if="showError || authStore.error" class="error-message">
          {{ authStore.error || 'Erreur lors de la connexion. Vérifiez votre code.' }}
        </div>

        <button type="submit" :disabled="authStore.loading || !tricountKey.trim()" class="login-button">
          <span v-if="authStore.loading">Connexion...</span>
          <span v-else>Accéder au Tricount</span>
        </button>
      </form>
    </div>
  </div>
</template>

<style scoped>
.login-container {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 100vh;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  padding: 1rem;
}

.login-card {
  background: white;
  border-radius: 12px;
  padding: 2.5rem;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.1);
  width: 100%;
  max-width: 400px;
}

h1 {
  margin: 0 0 0.5rem 0;
  color: #333;
  font-size: 1.75rem;
  text-align: center;
}

.subtitle {
  margin: 0 0 2rem 0;
  color: #666;
  font-size: 0.95rem;
  text-align: center;
}

.form-group {
  margin-bottom: 1.5rem;
}

label {
  display: block;
  margin-bottom: 0.5rem;
  color: #555;
  font-weight: 500;
  font-size: 0.9rem;
}

input {
  width: 100%;
  padding: 0.75rem;
  border: 2px solid #e0e0e0;
  border-radius: 8px;
  font-size: 1rem;
  transition: border-color 0.3s;
  box-sizing: border-box;
  font-family: 'Courier New', monospace;
  letter-spacing: 0.05em;
}

input:focus {
  outline: none;
  border-color: #667eea;
}

input:disabled {
  background-color: #f5f5f5;
  cursor: not-allowed;
}

.hint {
  display: block;
  margin-top: 0.5rem;
  color: #888;
  font-size: 0.85rem;
}

.error-message {
  background-color: #fee;
  color: #c33;
  padding: 0.75rem;
  border-radius: 6px;
  margin-bottom: 1rem;
  font-size: 0.9rem;
  border: 1px solid #fcc;
}

.login-button {
  width: 100%;
  padding: 0.875rem;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: white;
  border: none;
  border-radius: 8px;
  font-size: 1rem;
  font-weight: 600;
  cursor: pointer;
  transition: transform 0.2s, box-shadow 0.2s;
}

.login-button:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 5px 15px rgba(102, 126, 234, 0.4);
}

.login-button:active:not(:disabled) {
  transform: translateY(0);
}

.login-button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>
