/**
 * Fonctions pour comparer des snapshots et détecter les changements
 */

import type {LightweightSnapshot, Change, TricountSnapshot} from "./types";

/**
 * Génère un identifiant unique pour un changement
 * @return {string} L'identifiant généré
 */
export function generateChangeId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Compare deux snapshots légers et retourne les changements détectés
 * @param {LightweightSnapshot | null} oldSnapshot - Ancien snapshot (null si premier sync)
 * @param {LightweightSnapshot} newSnapshot - Nouveau snapshot
 * @param {string} tricountKey - Clé du tricount
 * @return {Change[]} Liste des changements détectés
 */
export function diffLightSnapshots(
  oldSnapshot: LightweightSnapshot | null,
  newSnapshot: LightweightSnapshot,
  tricountKey: string
): Change[] {
  const changes: Change[] = [];
  const timestamp = new Date().toISOString();

  if (!oldSnapshot) {
    return changes;
  }

  // Modifications du tricount
  if (oldSnapshot.title !== newSnapshot.title) {
    changes.push({
      id: generateChangeId(),
      type: "tricount_modified",
      timestamp,
      tricountKey,
      description: `Titre modifié: "${oldSnapshot.title}" → "${newSnapshot.title}"`,
      details: {
        field: "title",
        before: {title: oldSnapshot.title},
        after: {title: newSnapshot.title},
      },
    });
  }

  if (oldSnapshot.currency !== newSnapshot.currency) {
    changes.push({
      id: generateChangeId(),
      type: "tricount_modified",
      timestamp,
      tricountKey,
      description: `Devise modifiée: ${oldSnapshot.currency} → ${newSnapshot.currency}`,
      details: {
        field: "currency",
        before: {currency: oldSnapshot.currency},
        after: {currency: newSnapshot.currency},
      },
    });
  }

  // Participants
  const oldParticipants = new Set(oldSnapshot.participants || []);
  const newParticipants = new Set(newSnapshot.participants || []);

  for (const name of newParticipants) {
    if (!oldParticipants.has(name)) {
      changes.push({
        id: generateChangeId(),
        type: "participant_added",
        timestamp,
        tricountKey,
        description: `Participant ajouté: ${name}`,
        details: {participantName: name},
      });
    }
  }

  for (const name of oldParticipants) {
    if (!newParticipants.has(name)) {
      changes.push({
        id: generateChangeId(),
        type: "participant_removed",
        timestamp,
        tricountKey,
        description: `Participant supprimé: ${name}`,
        details: {participantName: name},
      });
    }
  }

  // Dépenses
  const oldExpenses = oldSnapshot.expenses || {};
  const newExpenses = newSnapshot.expenses || {};
  const oldExpenseIds = new Set(Object.keys(oldExpenses));
  const newExpenseIds = new Set(Object.keys(newExpenses));

  // Ajoutées
  for (const id of newExpenseIds) {
    if (!oldExpenseIds.has(id)) {
      const expense = newExpenses[id];
      changes.push({
        id: generateChangeId(),
        type: "expense_added",
        timestamp,
        tricountKey,
        description: `Dépense ajoutée: "${expense.description}" - ${expense.amount.toFixed(2)} ${newSnapshot.currency}`,
        details: {
          expenseId: id,
          expenseDescription: expense.description,
          after: expense,
        },
      });
    }
  }

  // Supprimées
  for (const id of oldExpenseIds) {
    if (!newExpenseIds.has(id)) {
      const expense = oldExpenses[id];
      changes.push({
        id: generateChangeId(),
        type: "expense_removed",
        timestamp,
        tricountKey,
        description: `Dépense supprimée: "${expense.description}" - ${expense.amount.toFixed(2)} ${oldSnapshot.currency}`,
        details: {
          expenseId: id,
          expenseDescription: expense.description,
          before: expense,
        },
      });
    }
  }

  // Modifiées
  for (const id of newExpenseIds) {
    if (oldExpenseIds.has(id)) {
      const oldExp = oldExpenses[id];
      const newExp = newExpenses[id];

      const modifications: string[] = [];
      if (oldExp.description !== newExp.description) {
        modifications.push(`description: "${oldExp.description}" → "${newExp.description}"`);
      }
      if (oldExp.amount !== newExp.amount) {
        modifications.push(`montant: ${oldExp.amount.toFixed(2)} → ${newExp.amount.toFixed(2)}`);
      }
      if (oldExp.date !== newExp.date) {
        modifications.push(`date: ${oldExp.date} → ${newExp.date}`);
      }
      if (oldExp.paidBy !== newExp.paidBy) {
        modifications.push(`payé par: ${oldExp.paidBy} → ${newExp.paidBy}`);
      }

      if (modifications.length > 0) {
        changes.push({
          id: generateChangeId(),
          type: "expense_modified",
          timestamp,
          tricountKey,
          description: `Dépense modifiée: "${newExp.description}" (${modifications.join(", ")})`,
          details: {
            expenseId: id,
            expenseDescription: newExp.description,
            before: oldExp,
            after: newExp,
          },
        });
      }
    }
  }

  return changes;
}

/**
 * Compare deux snapshots complets et retourne les changements détectés
 * NOTE: Cette fonction est conservée pour compatibilité mais n'est plus utilisée
 * car on utilise maintenant diffLightSnapshots pour éviter les problèmes de taille
 * @param {TricountSnapshot | null} oldSnapshot - Ancien snapshot (null si premier sync)
 * @param {TricountSnapshot} newSnapshot - Nouveau snapshot
 * @return {Change[]} Liste des changements détectés
 */
export function diffSnapshots(
  oldSnapshot: TricountSnapshot | null,
  newSnapshot: TricountSnapshot
): Change[] {
  const changes: Change[] = [];
  const timestamp = new Date().toISOString();
  const tricountKey = newSnapshot.tricountKey;

  if (!oldSnapshot) {
    return changes;
  }

  // 1. Modifications du tricount
  if (oldSnapshot.tricount.title !== newSnapshot.tricount.title) {
    changes.push({
      id: generateChangeId(),
      type: "tricount_modified",
      timestamp,
      tricountKey,
      description: `Titre modifié: "${oldSnapshot.tricount.title}" → "${newSnapshot.tricount.title}"`,
      details: {
        field: "title",
        before: {title: oldSnapshot.tricount.title},
        after: {title: newSnapshot.tricount.title},
      },
    });
  }

  if (oldSnapshot.tricount.currency !== newSnapshot.tricount.currency) {
    changes.push({
      id: generateChangeId(),
      type: "tricount_modified",
      timestamp,
      tricountKey,
      description: `Devise modifiée: ${oldSnapshot.tricount.currency} → ${newSnapshot.tricount.currency}`,
      details: {
        field: "currency",
        before: {currency: oldSnapshot.tricount.currency},
        after: {currency: newSnapshot.tricount.currency},
      },
    });
  }

  // 2. Participants - comparer par nom (plus stable que l'ID qui peut changer)
  const oldParticipantNames = new Set(
    Object.values(oldSnapshot.participantsById).map((p) => p.displayName || p.name)
  );
  const newParticipantNames = new Set(
    Object.values(newSnapshot.participantsById).map((p) => p.displayName || p.name)
  );

  for (const name of newParticipantNames) {
    if (!oldParticipantNames.has(name)) {
      changes.push({
        id: generateChangeId(),
        type: "participant_added",
        timestamp,
        tricountKey,
        description: `Participant ajouté: ${name}`,
        details: {participantName: name},
      });
    }
  }

  for (const name of oldParticipantNames) {
    if (!newParticipantNames.has(name)) {
      changes.push({
        id: generateChangeId(),
        type: "participant_removed",
        timestamp,
        tricountKey,
        description: `Participant supprimé: ${name}`,
        details: {participantName: name},
      });
    }
  }

  // 3. Dépenses
  // S'assurer que les objets existent et sont valides (protection contre problèmes de désérialisation Firestore)
  const oldExpenses = oldSnapshot.expensesById || {};
  const newExpenses = newSnapshot.expensesById || {};
  const oldExpenseIds = new Set(Object.keys(oldExpenses).map(String));
  const newExpenseIds = new Set(Object.keys(newExpenses).map(String));

  // Ajoutées
  for (const id of newExpenseIds) {
    if (!oldExpenseIds.has(id)) {
      const expense = newExpenses[id];
      changes.push({
        id: generateChangeId(),
        type: "expense_added",
        timestamp,
        tricountKey,
        description: `Dépense ajoutée: "${expense.description}" - ${expense.amount.toFixed(2)} ${newSnapshot.tricount.currency}`,
        details: {
          expenseId: id,
          expenseDescription: expense.description,
          after: {
            description: expense.description,
            amount: expense.amount,
            paidBy: expense.paidBy.displayName || expense.paidBy.name,
            date: expense.date,
          },
        },
      });
    }
  }

  // Supprimées
  for (const id of oldExpenseIds) {
    if (!newExpenseIds.has(id)) {
      const expense = oldExpenses[id];
      changes.push({
        id: generateChangeId(),
        type: "expense_removed",
        timestamp,
        tricountKey,
        description: `Dépense supprimée: "${expense.description}" - ${expense.amount.toFixed(2)} ${oldSnapshot.tricount.currency}`,
        details: {
          expenseId: id,
          expenseDescription: expense.description,
          before: {
            description: expense.description,
            amount: expense.amount,
            paidBy: expense.paidBy.displayName || expense.paidBy.name,
            date: expense.date,
          },
        },
      });
    }
  }

  // Modifiées
  for (const id of newExpenseIds) {
    if (oldExpenseIds.has(id)) {
      const oldExpense = oldExpenses[id];
      const newExpense = newExpenses[id];

      const modifications: string[] = [];
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};

      if (oldExpense.description !== newExpense.description) {
        modifications.push(`description: "${oldExpense.description}" → "${newExpense.description}"`);
        before.description = oldExpense.description;
        after.description = newExpense.description;
      }

      if (oldExpense.amount !== newExpense.amount) {
        modifications.push(`montant: ${oldExpense.amount.toFixed(2)} → ${newExpense.amount.toFixed(2)}`);
        before.amount = oldExpense.amount;
        after.amount = newExpense.amount;
      }

      if (oldExpense.date !== newExpense.date) {
        modifications.push(`date: ${oldExpense.date} → ${newExpense.date}`);
        before.date = oldExpense.date;
        after.date = newExpense.date;
      }

      const oldPaidBy = oldExpense.paidBy.displayName || oldExpense.paidBy.name;
      const newPaidBy = newExpense.paidBy.displayName || newExpense.paidBy.name;
      if (oldPaidBy !== newPaidBy) {
        modifications.push(`payé par: ${oldPaidBy} → ${newPaidBy}`);
        before.paidBy = oldPaidBy;
        after.paidBy = newPaidBy;
      }

      // Comparer les allocations (paidFor et leurs parts)
      const oldAllocations = new Map(
        oldExpense.paidFor.map((p) => [p.displayName || p.name, p.share ?? 0])
      );
      const newAllocations = new Map(
        newExpense.paidFor.map((p) => [p.displayName || p.name, p.share ?? 0])
      );

      const allocationChanges: string[] = [];

      // Personnes ajoutées à la dépense
      for (const [name, share] of newAllocations) {
        if (!oldAllocations.has(name)) {
          allocationChanges.push(`+${name} (${Math.abs(share).toFixed(2)})`);
        }
      }

      // Personnes retirées de la dépense
      for (const [name, share] of oldAllocations) {
        if (!newAllocations.has(name)) {
          allocationChanges.push(`-${name} (${Math.abs(share).toFixed(2)})`);
        }
      }

      // Parts modifiées
      for (const [name, newShare] of newAllocations) {
        const oldShare = oldAllocations.get(name);
        if (oldShare !== undefined && oldShare !== newShare) {
          allocationChanges.push(`${name}: ${Math.abs(oldShare).toFixed(2)} → ${Math.abs(newShare).toFixed(2)}`);
        }
      }

      if (allocationChanges.length > 0) {
        modifications.push(`allocations: ${allocationChanges.join(", ")}`);
        before.paidFor = oldExpense.paidFor.map((p) => p.displayName || p.name).join(", ");
        after.paidFor = newExpense.paidFor.map((p) => p.displayName || p.name).join(", ");
      }

      if (modifications.length > 0) {
        changes.push({
          id: generateChangeId(),
          type: "expense_modified",
          timestamp,
          tricountKey,
          description: `Dépense modifiée: "${newExpense.description}" (${modifications.join(", ")})`,
          details: {
            expenseId: id,
            expenseDescription: newExpense.description,
            before,
            after,
          },
        });
      }
    }
  }

  return changes;
}

