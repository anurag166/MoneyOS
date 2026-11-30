export function expenseHistory(state) {
  const purposes = new Map(state.purposes.map(p => [p.id, p.name]));
  const legacy = state.entries.filter(e => e.type === 'expense').map(e => ({
    id: e.id, date: e.date, amount: e.amount, account: e.account, legacy: true,
    merchant: e.person || '', purpose: purposes.get(e.purpose) || e.category || e.notes || 'Expense',
    method: e.method || '',
  }));
  return [...state.expenses, ...legacy].reverse().sort((a, b) => b.date.localeCompare(a.date));
}

export function filterHistory(rows, {month = '', account = '', query = ''} = {}) {
  const search = query.trim().toLowerCase();
  return rows.filter(e => (!month || e.date.startsWith(month)) &&
    (!account || (account === '@unassigned' ? !e.account : e.account === account)) &&
    (!search || [e.purpose, e.merchant, e.method].some(value => value?.toLowerCase().includes(search))));
}

export const totalSpent = rows => rows.reduce((total, expense) => total + expense.amount, 0);

export function spendingGroups(rows, field, label) {
  const groups = new Map();
  for (const row of rows) {
    const name = label(row[field] || '');
    const key = field === 'account' ? row[field] || '' : name.toLowerCase();
    const group = groups.get(key) || {name, amount: 0};
    group.amount += row.amount;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
}
