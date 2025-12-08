/**
 * Fonctions pour créer des snapshots de tricounts
 */

import type {Tricount, TricountSnapshot, LightweightSnapshot, Expense, TricountUser} from "./types";

/**
 * Crée un snapshot d'un tricount pour comparaison ultérieure
 * @param {string} tricountKey - Clé du tricount
 * @param {Tricount} tricount - Données du tricount
 * @return {TricountSnapshot} Le snapshot créé
 */
export function createSnapshot(
  tricountKey: string,
  tricount: Tricount
): TricountSnapshot {
  const expensesById: Record<string, Expense> = {};
  const participantsById: Record<string, TricountUser> = {};

  for (const expense of tricount.expenses || []) {
    // Utiliser String() pour garantir une clé string cohérente
    expensesById[String(expense.id)] = expense;
  }

  for (const participant of tricount.participants || []) {
    participantsById[String(participant.id)] = participant;
  }

  return {
    tricountKey,
    capturedAt: new Date().toISOString(),
    tricount,
    expensesById,
    participantsById,
  };
}

/**
 * Crée un snapshot léger pour stockage dans Firestore (évite limite 1MB)
 * @param {string} tricountKey - Clé du tricount
 * @param {Tricount} tricount - Données du tricount
 * @return {LightweightSnapshot} Le snapshot léger créé
 */
export function createLightweightSnapshot(
  tricountKey: string,
  tricount: Tricount
): LightweightSnapshot {
  const expenses: LightweightSnapshot["expenses"] = {};

  for (const expense of tricount.expenses || []) {
    expenses[String(expense.id)] = {
      description: expense.description,
      amount: expense.amount,
      paidBy: expense.paidBy.displayName || expense.paidBy.name,
      date: expense.date,
    };
  }

  return {
    tricountKey,
    capturedAt: new Date().toISOString(),
    title: tricount.title,
    currency: tricount.currency,
    expenses,
    participants: tricount.participants.map((p) => p.displayName || p.name),
  };
}

