import React, { useEffect, useState } from 'react';
import { listEntries } from '../../shared/api/entries/index.js';

export function Catalog() {
  const [entries, setEntries] = useState([]);
  useEffect(() => { listEntries().then(setEntries); }, []);
  return <ul>{entries.map(entry => <li key={entry.id}>{entry.name}</li>)}</ul>;
}
