export interface Installed {
  version: string;
  installedAt: number | undefined;
}

interface Entry {
  identifier?: { id?: string };
  version?: string;
  metadata?: { installedTimestamp?: number };
}

export function findInstalled(list: string, id: string): Installed | undefined {
  try {
    const entries = JSON.parse(list) as Entry[];
    const entry = entries.find((e) => e.identifier?.id?.toLowerCase() === id.toLowerCase());
    if (!entry?.version) return undefined;
    return { version: entry.version, installedAt: entry.metadata?.installedTimestamp };
  } catch {
    return undefined;
  }
}

export function isReplaced(running: Installed, now: Installed): boolean {
  if (now.version !== running.version) return true;
  return running.installedAt !== undefined && now.installedAt !== running.installedAt;
}
