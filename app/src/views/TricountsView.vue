<script setup lang="ts">
import { onMounted } from 'vue'
import { useAuthStore } from '@/stores/auth'

const authStore = useAuthStore()

onMounted(() => {
  // Initialiser le store si nécessaire
  authStore.init()
})
</script>

<template>
  <div class="tricounts-container">
    <header class="header">
      <h1>{{ authStore.tricount?.title || 'Tricount' }}</h1>
      <div class="user-info">
        <button @click="authStore.logout" class="logout-button">Déconnexion</button>
      </div>
    </header>

    <main class="main-content" v-if="authStore.tricount">
      <!-- Informations générales -->
      <div class="info-card">
        <h2>Informations</h2>
        <div class="info-grid">
          <div class="info-item">
            <span class="info-label">Devise:</span>
            <span class="info-value">{{ authStore.tricount.currency }}</span>
          </div>
          <div class="info-item">
            <span class="info-label">Participants:</span>
            <span class="info-value">{{ authStore.tricount.participants.length }}</span>
          </div>
          <div class="info-item" v-if="authStore.tricount.created">
            <span class="info-label">Créé le:</span>
            <span class="info-value">{{ new Date(authStore.tricount.created).toLocaleDateString('fr-FR') }}</span>
          </div>
        </div>
      </div>

      <!-- Participants -->
      <div class="info-card" v-if="authStore.tricount.participants.length > 0">
        <h2>Participants</h2>
        <ul class="participants-list">
          <li
            v-for="participant in authStore.tricount.participants"
            :key="participant.id"
          >
            {{ participant.displayName || participant.name || participant.id }}
          </li>
        </ul>
      </div>

      <!-- Dépenses -->
      <div class="info-card" v-if="authStore.tricount.expenses && authStore.tricount.expenses.length > 0">
        <h2>Dépenses</h2>
        <ul class="expenses-list">
          <li
            v-for="expense in authStore.tricount.expenses"
            :key="expense.id"
            class="expense-item"
          >
            <div class="expense-header">
              <strong>{{ expense.description }}</strong>
              <span class="expense-amount">
                {{ expense.amount.toFixed(2) }} {{ authStore.tricount.currency }}
              </span>
            </div>
            <div class="expense-details">
              <span class="expense-paid-by">
                Payé par: {{ expense.paidBy.displayName || expense.paidBy.name || expense.paidBy.id }}
              </span>
              <span v-if="expense.paidFor.length > 0" class="expense-paid-for">
                Pour: {{ expense.paidFor.map(p => p.displayName || p.name || p.id).join(', ') }}
              </span>
              <span v-if="expense.date" class="expense-date">
                {{ new Date(expense.date).toLocaleDateString('fr-FR') }}
              </span>
            </div>
          </li>
        </ul>
      </div>

      <!-- Soldes -->
      <div class="info-card" v-if="authStore.tricount.balances && authStore.tricount.balances.length > 0">
        <h2>Soldes</h2>
        <ul class="balances-list">
          <li
            v-for="balance in authStore.tricount.balances"
            :key="balance.user.id"
            class="balance-item"
          >
            <span class="balance-user">
              {{ balance.user.displayName || balance.user.name || balance.user.id }}
            </span>
            <span
              class="balance-amount"
              :class="{
                negative: balance.balance < 0,
                positive: balance.balance > 0,
                zero: balance.balance === 0
              }"
            >
              {{ balance.balance > 0 ? '+' : '' }}{{ balance.balance.toFixed(2) }}
              {{ authStore.tricount.currency }}
            </span>
          </li>
        </ul>
      </div>

      <!-- État vide si pas de dépenses -->
      <div v-else-if="!authStore.tricount.expenses || authStore.tricount.expenses.length === 0" class="empty-state">
        <p>Aucune dépense enregistrée.</p>
      </div>
    </main>

    <!-- État de chargement -->
    <main class="main-content" v-else-if="authStore.loading">
      <div class="loading">
        Chargement du Tricount...
      </div>
    </main>

    <!-- Erreur -->
    <main class="main-content" v-else-if="authStore.error">
      <div class="error">
        {{ authStore.error }}
      </div>
    </main>
  </div>
</template>

<style scoped>
.tricounts-container {
  min-height: 100vh;
  background-color: #f5f5f5;
}

.header {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: white;
  padding: 1.5rem 2rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1);
}

.header h1 {
  margin: 0;
  font-size: 1.5rem;
}

.user-info {
  display: flex;
  align-items: center;
  gap: 1rem;
}

.logout-button {
  padding: 0.5rem 1rem;
  background: rgba(255, 255, 255, 0.2);
  color: white;
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.2s;
}

.logout-button:hover {
  background: rgba(255, 255, 255, 0.3);
}

.main-content {
  max-width: 1200px;
  margin: 0 auto;
  padding: 2rem;
}

.loading,
.error,
.empty-state {
  text-align: center;
  padding: 3rem;
  color: #666;
}

.error {
  color: #c33;
  background: #fee;
  border-radius: 8px;
  border: 1px solid #fcc;
}

.info-card {
  background: white;
  border-radius: 12px;
  padding: 1.5rem;
  margin-bottom: 1.5rem;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.info-card h2 {
  margin: 0 0 1.5rem 0;
  color: #333;
  font-size: 1.25rem;
  border-bottom: 2px solid #f0f0f0;
  padding-bottom: 0.75rem;
}

.info-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 1rem;
}

.info-item {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.info-label {
  color: #666;
  font-size: 0.9rem;
}

.info-value {
  color: #333;
  font-weight: 600;
  font-size: 1.1rem;
}

.participants-list,
.expenses-list,
.balances-list {
  list-style: none;
  padding: 0;
  margin: 0;
}

.participants-list li {
  padding: 0.75rem;
  border-bottom: 1px solid #f0f0f0;
  color: #666;
}

.participants-list li:last-child {
  border-bottom: none;
}

.expense-item {
  padding: 1rem;
  border-bottom: 1px solid #f0f0f0;
  background: #fafafa;
  border-radius: 8px;
  margin-bottom: 0.75rem;
}

.expense-item:last-child {
  margin-bottom: 0;
}

.expense-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.5rem;
}

.expense-header strong {
  color: #333;
  font-size: 1.1rem;
}

.expense-amount {
  color: #667eea;
  font-weight: 600;
  font-size: 1.1rem;
}

.expense-details {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.9rem;
  color: #666;
}

.expense-paid-by,
.expense-paid-for,
.expense-date {
  display: block;
}

.balance-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 1rem;
  border-bottom: 1px solid #f0f0f0;
  background: #fafafa;
  border-radius: 8px;
  margin-bottom: 0.75rem;
}

.balance-item:last-child {
  margin-bottom: 0;
}

.balance-user {
  color: #333;
  font-weight: 500;
}

.balance-amount {
  font-weight: 600;
  font-size: 1.1rem;
}

.balance-amount.negative {
  color: #c33;
}

.balance-amount.positive {
  color: #3c3;
}

.balance-amount.zero {
  color: #666;
}
</style>
