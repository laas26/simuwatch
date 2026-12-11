import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMockServer } from './mock-server.js';

// Os testes do painel servem dashboard/dist. Este setup garante que a
// compilacao TypeScript do painel exista antes de os servidores subirem.
export default async function globalSetup(): Promise<() => Promise<void>> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const dashboardDir = path.resolve(here, '../../dashboard');
  // Sempre recompila para que o painel servido acompanhe o fonte TypeScript.
  // `shell` e necessario no Windows para resolver npm.cmd.
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(npm, ['run', 'build'], { cwd: dashboardDir, stdio: 'inherit', shell: process.platform === 'win32' });

  const mockServer = await createMockServer({ port: 4173 });
  return async () => mockServer.close();
}
