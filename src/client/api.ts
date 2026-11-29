export async function api<T>(path: string, input?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, input === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || `Request failed (${response.status})`);
  return value as T;
}
export function downloadJson(value: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const time = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
export const percent = (value: number | null) => value === null ? '—' : `${value.toFixed(1)}%`;
