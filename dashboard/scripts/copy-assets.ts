import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dist = path.join(root, 'dist');

function copyFile(relativeSource: string, relativeTarget: string): void {
  const source = path.join(root, relativeSource);
  const target = path.join(dist, relativeTarget);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
}

function copyDirectory(relativeSource: string, relativeTarget: string): void {
  const source = path.join(root, relativeSource);
  const target = path.join(dist, relativeTarget);
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true });
}

function verifyPackagedReports(): void {
  for (const reportName of ['live-report.json', 'demo-scenarios.json']) {
    const reportPath = path.join(dist, 'public', 'data', reportName);
    if (!fs.existsSync(reportPath)) {
      if (process.env.SIMUWATCH_PAGES_REQUIRE_REPORTS === 'true') {
        throw new Error(`${reportName} é obrigatório para o artifact do GitHub Pages.`);
      }
      continue;
    }

    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8')) as {
      monitors?: Array<{ evidence?: { screenshotPath?: string } }>;
    };
    if (!Array.isArray(report.monitors)) {
      throw new Error(`${reportName} não contém a lista de simuladores esperada.`);
    }
    for (const monitor of report.monitors) {
      const screenshotPath = monitor.evidence?.screenshotPath;
      if (!screenshotPath) continue;
      if (!/^\.\/public\/evidences\/[A-Za-z0-9._-]+\.png$/.test(screenshotPath)) {
        throw new Error(`${reportName} contém caminho de screenshot fora da pasta pública: ${screenshotPath}`);
      }
      const packagedScreenshot = path.resolve(dist, screenshotPath.slice(2));
      if (!packagedScreenshot.startsWith(`${path.join(dist, 'public', 'evidences')}${path.sep}`)
        || !fs.existsSync(packagedScreenshot)) {
        throw new Error(`${reportName} referencia screenshot ausente no build: ${screenshotPath}`);
      }
    }
  }
}

// O painel é estático: index.html, CSS e assets públicos acompanham a saída
// compilada para que os caminhos relativos continuem válidos no Pages.
copyFile('index.html', 'index.html');
copyFile('src/styles.css', 'src/styles.css');
copyDirectory('public', 'public');

// As aplicacoes canvas publicadas junto com o painel ficam em
// dashboard/dist/simuladores/, na mesma origem do GitHub Pages.
const simulatorsSource = path.resolve(root, '..', 'simuladores');
if (!fs.existsSync(simulatorsSource)) {
  if (process.env.SIMUWATCH_PAGES_REQUIRE_REPORTS === 'true') {
    throw new Error('Pasta simuladores/ ausente; ela e obrigatoria para o artifact do Pages.');
  }
} else {
  copyDirectory('../simuladores', 'simuladores');
}

verifyPackagedReports();

const simulatorsIndex = path.join(dist, 'simuladores', 'arena-sumo', 'index.html');
const labyrinthIndex = path.join(dist, 'simuladores', 'robo-labirinto', 'index.html');
if (!fs.existsSync(simulatorsIndex) || !fs.existsSync(labyrinthIndex)) {
  throw new Error('Os dois simuladores proprios precisam estar em dashboard/dist/simuladores/.');
}

console.log(`Assets estaticos, simuladores, relatorios e evidencias copiados para ${dist}`);
