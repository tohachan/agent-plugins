import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { listEntries } from '../../shared/api/entries/index.js';

export const entryKeys = {
  list: ['entries', 'list'],
  detail: id => ['entries', 'detail', id],
};

export function Catalog() {
  const list = useQuery({ queryKey: entryKeys.list, queryFn: listEntries });
  const detail = useQuery({
    queryKey: entryKeys.detail('a'),
    queryFn: async () => (await listEntries()).find(entry => entry.id === 'a'),
  });
  return <>
    <section aria-label="Entries"><ul>{list.data?.map(entry => <li key={entry.id}>{entry.name}</li>)}</ul></section>
    <section aria-label="Selected entry"><h2>Selected entry</h2><p>{detail.data?.name}</p></section>
  </>;
}
