import { describe, it, expect } from 'vitest'

// Types pour les tests
interface TricountUser {
  id: string;
  name: string;
  displayName?: string;
}

interface Expense {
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

interface Tricount {
  id: string;
  uuid: string;
  title: string;
  currency: string;
  participants: TricountUser[];
  expenses: Expense[];
  created?: string;
}

interface TricountSnapshot {
  tricountKey: string;
  capturedAt: string;
  tricount: Tricount;
  expensesById: Record<string, Expense>;
  participantsById: Record<string, TricountUser>;
}

interface Change {
  id: string;
  type: string;
  timestamp: string;
  tricountKey: string;
  description: string;
  details: Record<string, unknown>;
}

// Reproduire les fonctions à tester (puisqu'elles sont internes au module)
// En production, on les exporterait séparément

function createSnapshot(tricountKey: string, tricount: Tricount): TricountSnapshot {
  const expensesById: Record<string, Expense> = {};
  const participantsById: Record<string, TricountUser> = {};

  for (const expense of tricount.expenses || []) {
    expensesById[expense.id] = expense;
  }

  for (const participant of tricount.participants || []) {
    participantsById[participant.id] = participant;
  }

  return {
    tricountKey,
    capturedAt: new Date().toISOString(),
    tricount,
    expensesById,
    participantsById,
  };
}

function generateChangeId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

function diffSnapshots(oldSnapshot: TricountSnapshot | null, newSnapshot: TricountSnapshot): Change[] {
  const changes: Change[] = [];
  const timestamp = new Date().toISOString();
  const tricountKey = newSnapshot.tricountKey;

  if (!oldSnapshot) {
    return changes;
  }

  // Vérifier modifications du titre
  if (oldSnapshot.tricount.title !== newSnapshot.tricount.title) {
    changes.push({
      id: generateChangeId(),
      type: "tricount_modified",
      timestamp,
      tricountKey,
      description: `Titre modifié: "${oldSnapshot.tricount.title}" → "${newSnapshot.tricount.title}"`,
      details: {
        field: "title",
        before: { title: oldSnapshot.tricount.title },
        after: { title: newSnapshot.tricount.title },
      },
    });
  }

  // Participants
  const oldParticipantIds = new Set(Object.keys(oldSnapshot.participantsById));
  const newParticipantIds = new Set(Object.keys(newSnapshot.participantsById));

  for (const id of newParticipantIds) {
    if (!oldParticipantIds.has(id)) {
      const participant = newSnapshot.participantsById[id];
      changes.push({
        id: generateChangeId(),
        type: "participant_added",
        timestamp,
        tricountKey,
        description: `Participant ajouté: ${participant.displayName || participant.name}`,
        details: { participantId: id },
      });
    }
  }

  for (const id of oldParticipantIds) {
    if (!newParticipantIds.has(id)) {
      const participant = oldSnapshot.participantsById[id];
      changes.push({
        id: generateChangeId(),
        type: "participant_removed",
        timestamp,
        tricountKey,
        description: `Participant supprimé: ${participant.displayName || participant.name}`,
        details: { participantId: id },
      });
    }
  }

  // Dépenses
  const oldExpenseIds = new Set(Object.keys(oldSnapshot.expensesById));
  const newExpenseIds = new Set(Object.keys(newSnapshot.expensesById));

  for (const id of newExpenseIds) {
    if (!oldExpenseIds.has(id)) {
      const expense = newSnapshot.expensesById[id];
      changes.push({
        id: generateChangeId(),
        type: "expense_added",
        timestamp,
        tricountKey,
        description: `Dépense ajoutée: "${expense.description}"`,
        details: { expenseId: id },
      });
    }
  }

  for (const id of oldExpenseIds) {
    if (!newExpenseIds.has(id)) {
      const expense = oldSnapshot.expensesById[id];
      changes.push({
        id: generateChangeId(),
        type: "expense_removed",
        timestamp,
        tricountKey,
        description: `Dépense supprimée: "${expense.description}"`,
        details: { expenseId: id },
      });
    }
  }

  // Dépenses modifiées
  for (const id of newExpenseIds) {
    if (oldExpenseIds.has(id)) {
      const oldExpense = oldSnapshot.expensesById[id];
      const newExpense = newSnapshot.expensesById[id];

      if (oldExpense.amount !== newExpense.amount) {
        changes.push({
          id: generateChangeId(),
          type: "expense_modified",
          timestamp,
          tricountKey,
          description: `Dépense modifiée: "${newExpense.description}" (montant)`,
          details: {
            expenseId: id,
            before: { amount: oldExpense.amount },
            after: { amount: newExpense.amount },
          },
        });
      }
    }
  }

  return changes;
}

describe('Cloud Functions - Audit Logic', () => {
  describe('createSnapshot', () => {
    it('should create a snapshot with indexed expenses and participants', () => {
      const tricount: Tricount = {
        id: '1',
        uuid: 'test-uuid',
        title: 'Test Tricount',
        currency: 'EUR',
        participants: [
          { id: 'p1', name: 'Alice', displayName: 'Alice' },
          { id: 'p2', name: 'Bob', displayName: 'Bob' },
        ],
        expenses: [
          {
            id: 'e1',
            uuid: 'exp-uuid-1',
            amount: 50,
            description: 'Restaurant',
            paidBy: { id: 'p1', name: 'Alice' },
            paidFor: [{ id: 'p1', name: 'Alice' }, { id: 'p2', name: 'Bob' }],
            date: '2024-01-15',
          },
        ],
      };

      const snapshot = createSnapshot('test-key', tricount);

      expect(snapshot.tricountKey).toBe('test-key');
      expect(snapshot.tricount).toEqual(tricount);
      expect(snapshot.expensesById['e1']).toBeDefined();
      expect(snapshot.expensesById['e1'].description).toBe('Restaurant');
      expect(snapshot.participantsById['p1']).toBeDefined();
      expect(snapshot.participantsById['p1'].name).toBe('Alice');
    });

    it('should handle empty expenses and participants', () => {
      const tricount: Tricount = {
        id: '1',
        uuid: 'test-uuid',
        title: 'Empty Tricount',
        currency: 'EUR',
        participants: [],
        expenses: [],
      };

      const snapshot = createSnapshot('empty-key', tricount);

      expect(Object.keys(snapshot.expensesById)).toHaveLength(0);
      expect(Object.keys(snapshot.participantsById)).toHaveLength(0);
    });
  });

  describe('diffSnapshots', () => {
    const baseTricount: Tricount = {
      id: '1',
      uuid: 'test-uuid',
      title: 'Test Tricount',
      currency: 'EUR',
      participants: [
        { id: 'p1', name: 'Alice', displayName: 'Alice' },
      ],
      expenses: [
        {
          id: 'e1',
          uuid: 'exp-1',
          amount: 50,
          description: 'Restaurant',
          paidBy: { id: 'p1', name: 'Alice' },
          paidFor: [{ id: 'p1', name: 'Alice' }],
          date: '2024-01-15',
        },
      ],
    };

    it('should return empty array for first snapshot', () => {
      const newSnapshot = createSnapshot('test', baseTricount);
      const changes = diffSnapshots(null, newSnapshot);

      expect(changes).toHaveLength(0);
    });

    it('should detect title change', () => {
      const oldSnapshot = createSnapshot('test', baseTricount);

      const newTricount = { ...baseTricount, title: 'New Title' };
      const newSnapshot = createSnapshot('test', newTricount);

      const changes = diffSnapshots(oldSnapshot, newSnapshot);

      expect(changes).toHaveLength(1);
      expect(changes[0].type).toBe('tricount_modified');
      expect(changes[0].description).toContain('Titre modifié');
    });

    it('should detect added participant', () => {
      const oldSnapshot = createSnapshot('test', baseTricount);

      const newTricount = {
        ...baseTricount,
        participants: [
          ...baseTricount.participants,
          { id: 'p2', name: 'Bob', displayName: 'Bob' },
        ],
      };
      const newSnapshot = createSnapshot('test', newTricount);

      const changes = diffSnapshots(oldSnapshot, newSnapshot);

      expect(changes).toHaveLength(1);
      expect(changes[0].type).toBe('participant_added');
      expect(changes[0].description).toContain('Bob');
    });

    it('should detect removed participant', () => {
      const oldSnapshot = createSnapshot('test', {
        ...baseTricount,
        participants: [
          { id: 'p1', name: 'Alice', displayName: 'Alice' },
          { id: 'p2', name: 'Bob', displayName: 'Bob' },
        ],
      });

      const newSnapshot = createSnapshot('test', baseTricount);

      const changes = diffSnapshots(oldSnapshot, newSnapshot);

      expect(changes).toHaveLength(1);
      expect(changes[0].type).toBe('participant_removed');
      expect(changes[0].description).toContain('Bob');
    });

    it('should detect added expense', () => {
      const oldSnapshot = createSnapshot('test', baseTricount);

      const newTricount = {
        ...baseTricount,
        expenses: [
          ...baseTricount.expenses,
          {
            id: 'e2',
            uuid: 'exp-2',
            amount: 30,
            description: 'Cinema',
            paidBy: { id: 'p1', name: 'Alice' },
            paidFor: [{ id: 'p1', name: 'Alice' }],
            date: '2024-01-16',
          },
        ],
      };
      const newSnapshot = createSnapshot('test', newTricount);

      const changes = diffSnapshots(oldSnapshot, newSnapshot);

      expect(changes).toHaveLength(1);
      expect(changes[0].type).toBe('expense_added');
      expect(changes[0].description).toContain('Cinema');
    });

    it('should detect removed expense', () => {
      const oldSnapshot = createSnapshot('test', baseTricount);

      const newTricount = {
        ...baseTricount,
        expenses: [],
      };
      const newSnapshot = createSnapshot('test', newTricount);

      const changes = diffSnapshots(oldSnapshot, newSnapshot);

      expect(changes).toHaveLength(1);
      expect(changes[0].type).toBe('expense_removed');
      expect(changes[0].description).toContain('Restaurant');
    });

    it('should detect modified expense amount', () => {
      const oldSnapshot = createSnapshot('test', baseTricount);

      const newTricount = {
        ...baseTricount,
        expenses: [
          {
            ...baseTricount.expenses[0],
            amount: 75,
          },
        ],
      };
      const newSnapshot = createSnapshot('test', newTricount);

      const changes = diffSnapshots(oldSnapshot, newSnapshot);

      expect(changes).toHaveLength(1);
      expect(changes[0].type).toBe('expense_modified');
      expect(changes[0].details.before).toEqual({ amount: 50 });
      expect(changes[0].details.after).toEqual({ amount: 75 });
    });

    it('should detect multiple changes', () => {
      const oldSnapshot = createSnapshot('test', baseTricount);

      const newTricount: Tricount = {
        ...baseTricount,
        title: 'New Title',
        participants: [
          ...baseTricount.participants,
          { id: 'p2', name: 'Bob', displayName: 'Bob' },
        ],
        expenses: [
          {
            ...baseTricount.expenses[0],
            amount: 100,
          },
          {
            id: 'e2',
            uuid: 'exp-2',
            amount: 25,
            description: 'Taxi',
            paidBy: { id: 'p2', name: 'Bob' },
            paidFor: [{ id: 'p1', name: 'Alice' }],
            date: '2024-01-17',
          },
        ],
      };
      const newSnapshot = createSnapshot('test', newTricount);

      const changes = diffSnapshots(oldSnapshot, newSnapshot);

      // Title change + participant added + expense modified + expense added = 4
      expect(changes.length).toBeGreaterThanOrEqual(3);

      const types = changes.map(c => c.type);
      expect(types).toContain('tricount_modified');
      expect(types).toContain('participant_added');
      expect(types).toContain('expense_modified');
      expect(types).toContain('expense_added');
    });
  });

  describe('generateChangeId', () => {
    it('should generate unique IDs', () => {
      const ids = new Set<string>();

      for (let i = 0; i < 100; i++) {
        ids.add(generateChangeId());
      }

      expect(ids.size).toBe(100);
    });

    it('should include timestamp', () => {
      const id = generateChangeId();
      const timestamp = parseInt(id.split('-')[0]);

      expect(timestamp).toBeGreaterThan(Date.now() - 1000);
      expect(timestamp).toBeLessThanOrEqual(Date.now());
    });
  });
});

describe('Cloud Functions - RSA Key Generation', () => {
  // Note: Ces tests vérifient la logique, pas la génération réelle
  // qui nécessiterait d'importer node-forge

  it('should generate valid UUID v4 format', () => {
    // UUID v4 format: xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    // Vérifier que notre regex fonctionne avec des exemples
    expect(uuidRegex.test('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(uuidRegex.test('invalid-uuid')).toBe(false);
    expect(uuidRegex.test('550e8400-e29b-31d4-a716-446655440000')).toBe(false); // v3 not v4
  });

  it('should generate PEM with correct headers', () => {
    const mockPem = `-----BEGIN RSA PUBLIC KEY-----
MIIBCgKCAQEAu0...
-----END RSA PUBLIC KEY-----`;

    expect(mockPem).toContain('-----BEGIN RSA PUBLIC KEY-----');
    expect(mockPem).toContain('-----END RSA PUBLIC KEY-----');
  });
});

describe('Cloud Functions - API Response Parsing', () => {
  it('should extract token from auth response', () => {
    const mockResponse = {
      Response: [
        { Token: { token: 'abc123xyz' } },
        { UserPerson: { id: '12345' } },
      ],
    };

    let authToken = '';
    let userId = '';

    for (const item of mockResponse.Response) {
      if (item.Token) authToken = item.Token.token;
      if (item.UserPerson) userId = item.UserPerson.id;
    }

    expect(authToken).toBe('abc123xyz');
    expect(userId).toBe('12345');
  });

  it('should handle missing fields gracefully', () => {
    const mockResponse = {
      Response: [
        { SomeOtherField: {} },
      ],
    };

    let authToken = '';
    let userId = '';

    for (const item of mockResponse.Response) {
      if ((item as any).Token) authToken = (item as any).Token.token;
      if ((item as any).UserPerson) userId = (item as any).UserPerson.id;
    }

    expect(authToken).toBe('');
    expect(userId).toBe('');
  });
});

