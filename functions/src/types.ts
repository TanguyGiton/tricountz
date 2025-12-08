/**
 * Types pour l'audit et les snapshots
 */

export interface TricountUser {
  id: string;
  uuid?: string;
  name: string;
  displayName?: string;
  share?: number; // Montant exact de la part (dans le contexte d'une allocation)
}

export interface Expense {
  id: string;
  uuid: string;
  amount: number;
  description: string;
  paidBy: TricountUser;
  paidFor: TricountUser[];
  date: string;
  created?: string;
  updated?: string;
}

export interface Balance {
  user: TricountUser;
  balance: number;
}

export interface Tricount {
  id: string;
  uuid: string;
  title: string;
  currency: string;
  participants: TricountUser[];
  expenses: Expense[];
  balances?: Balance[];
  created?: string;
}

export interface TricountSnapshot {
  tricountKey: string;
  capturedAt: string;
  tricount: Tricount;
  expensesById: Record<string, Expense>;
  participantsById: Record<string, TricountUser>;
}

// Version légère du snapshot pour stockage Firestore (évite la limite de 1MB)
export interface LightweightSnapshot {
  tricountKey: string;
  capturedAt: string;
  title: string;
  currency: string;
  // Stocker seulement les infos essentielles des dépenses pour le diff
  expenses: Record<string, {
    description: string;
    amount: number;
    paidBy: string;
    date: string;
  }>;
  participants: string[]; // Liste des noms de participants
}

export type ChangeType =
  | "tricount_created"
  | "expense_added"
  | "expense_removed"
  | "expense_modified"
  | "participant_added"
  | "participant_removed"
  | "tricount_modified";

export interface Change {
  id: string;
  type: ChangeType;
  timestamp: string;
  tricountKey: string;
  description: string;
  details: {
    expenseId?: string;
    expenseDescription?: string;
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
    participantId?: string;
    participantName?: string;
    field?: string;
  };
}

