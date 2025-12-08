/**
 * Fonctions pour générer l'historique initial d'un tricount
 */

import type {Tricount, Change, ChangeType} from "./types";

/**
 * Génère un historique initial basé sur les dates de création/modification
 * C'est un historique partiel mais qui donne une idée de l'évolution
 * @param {string} tricountKey - Clé du tricount
 * @param {Tricount} tricount - Données du tricount
 * @return {Change[]} Liste des changements initiaux
 */
export function generateInitialHistory(
  tricountKey: string,
  tricount: Tricount
): Change[] {
  const changes: Change[] = [];

  // 1. Création du tricount
  if (tricount.created) {
    changes.push({
      id: `init-tricount-${tricount.id}`,
      type: "tricount_created" as ChangeType,
      timestamp: tricount.created,
      tricountKey,
      description: `Tricount "${tricount.title}" créé`,
      details: {
        field: "creation",
        after: {
          title: tricount.title,
          currency: tricount.currency,
        },
      },
    });
  }

  // 2. Ajout des participants (basé sur leurs dates de création si disponibles)
  // Note: L'API ne fournit pas toujours la date de création des membres
  // On les ajoute avec la date de création du tricount comme approximation
  for (const participant of tricount.participants) {
    changes.push({
      id: `init-participant-${participant.id}`,
      type: "participant_added",
      timestamp: tricount.created || new Date().toISOString(),
      tricountKey,
      description: `Participant ajouté: ${participant.displayName || participant.name}`,
      details: {
        participantId: participant.id,
        participantName: participant.displayName || participant.name,
      },
    });
  }

  // 3. Création et modification des dépenses
  for (const expense of tricount.expenses) {
    // Utiliser la date de création si disponible, sinon la date de la dépense, sinon maintenant
    const createdDate = expense.created || expense.date || tricount.created || new Date().toISOString();

    // Événement de création (toujours généré)
    changes.push({
      id: `init-expense-created-${expense.id}`,
      type: "expense_added",
      timestamp: createdDate,
      tricountKey,
      description: `Dépense ajoutée: "${expense.description}" - ${expense.amount.toFixed(2)} ${tricount.currency}`,
      details: {
        expenseId: expense.id,
        expenseDescription: expense.description,
        after: {
          description: expense.description,
          amount: expense.amount,
          paidBy: expense.paidBy.displayName || expense.paidBy.name,
          date: expense.date,
          paidFor: expense.paidFor.map((p) => p.displayName || p.name).join(", "),
        },
      },
    });

    // Événement de modification (si updated différent de created)
    if (expense.updated && expense.created && expense.updated !== expense.created) {
      changes.push({
        id: `init-expense-updated-${expense.id}`,
        type: "expense_modified",
        timestamp: expense.updated,
        tricountKey,
        description: `Dépense modifiée: "${expense.description}" (détails non disponibles)`,
        details: {
          expenseId: expense.id,
          expenseDescription: expense.description,
        },
      });
    }
  }

  // Trier par date (du plus ancien au plus récent)
  changes.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  return changes;
}

