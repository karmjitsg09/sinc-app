import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Metadata } from 'next';
import LegalPage from '@/components/legal/LegalPage';

export const metadata: Metadata = { title: 'Open-Source Licences', alternates: { canonical: '/open-source-licenses' } };
// Read from the lockfile once, while the site is built, so the list always fits what is installed.
export const dynamic = 'force-static';

interface LockedPackage {
  version?: string;
  license?: string;
  dev?: boolean;
  link?: boolean;
}

async function packages() {
  const lock = JSON.parse(await readFile(path.join(process.cwd(), 'package-lock.json'), 'utf8')) as { packages: Record<string, LockedPackage> };
  const found = new Map<string, { name: string; version?: string; license: string }>();
  for (const [place, p] of Object.entries(lock.packages)) {
    if (!place.includes('node_modules/') || p.dev || p.link || !p.license) continue;
    const name = place.slice(place.lastIndexOf('node_modules/') + 'node_modules/'.length);
    found.set(`${name}@${p.version}`, { name, version: p.version, license: p.license });
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export default async function OpenSourceLicensesPage() {
  const list = await packages();
  return (
    <LegalPage title="Open-Source Licences" activeSlug="licenses">
      <p>
        The SINC website is built with the open-source software below. Thank you to everyone who works on it. Each name leads to the package,
        with its full licence text.
      </p>
      <p>The typeface is <a href="https://github.com/tokotype/PlusJakartaSans" rel="noreferrer">Plus Jakarta Sans</a>, under the SIL Open Font License 1.1.</p>
      <ul className="sinc-legal-packages">
        {list.map((p) => (
          <li key={`${p.name}@${p.version}`}>
            <a href={`https://www.npmjs.com/package/${p.name}/v/${p.version}`} rel="noreferrer">{p.name}</a>
            <span>{p.version}</span>
            <span>{p.license}</span>
          </li>
        ))}
      </ul>
    </LegalPage>
  );
}
