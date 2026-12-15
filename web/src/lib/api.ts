export type Settings = {
  app_name: string;
  currency_code: string;
  currency_symbol: string;
  theme: 'dark' | 'light';
  backup_enabled: string;
  backup_hour: string;
  retention_days: string;
};

export async function fetchSettings(): Promise<Settings> {
  const r = await fetch('/api/settings');
  if (!r.ok) throw new Error('Failed to load settings');
  return (await r.json()) as Settings;
}

export async function patchSettings(patch: Partial<Settings>): Promise<Settings> {
  const r = await fetch('/api/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!r.ok) throw new Error('Failed to save settings');
  return (await r.json()) as Settings;
}
