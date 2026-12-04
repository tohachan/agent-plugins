async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error('Request failed');
  return response.json();
}

export function listEntries() {
  return request('/api/entries');
}

export function renameEntry(id, name) {
  return request('/api/entries/' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}
