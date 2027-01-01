/** Keep the same first match as Array.find, including legacy duplicate IDs.
 * Build a local index only for repeated lookups in one synchronous projection. */
export function firstBy<T>(rows: readonly T[], key: (row: T) => string, batch: boolean) {
  let first: {id: string; row: T | undefined} | undefined;
  let index: Map<string, T> | undefined;
  return (value: string) => {
    // One artifact can still lead to a long chain of distinct source IDs.
    if (!batch && !index) {
      first ??= {id: value, row: rows.find(row => key(row) === value)};
      if (value === first.id) return first.row;
    }
    if (!index) {
      index = new Map();
      for (const row of rows) {
        const id = key(row);
        if (!index.has(id)) index.set(id, row);
      }
    }
    return index.get(value);
  };
}

export function groupRecords<T>(rows: readonly T[], key: (row: T) => string | undefined) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    if (id === undefined) continue;
    const group = groups.get(id);
    if (group) group.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}
