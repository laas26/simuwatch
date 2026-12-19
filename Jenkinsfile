/*
 * =============================================================================
 *  Pipeline DevSecOps do SimuWatch (segurança no CI/CD com Jenkins)
 * =============================================================================
 *
 *  Etapas:
 *    1. Checkout       - obter o codigo-fonte do repositorio
 *    2. Build          - preparar as aplicacoes (npm ci + build do painel)
 *    3. Testes         - typecheck + 37 testes unitarios + 37 E2E (Playwright)
 *    4. Security Scan  - Gitleaks (segredos) + Trivy (vulnerabilidades)
 *                        -> duas verificacoes automatizadas de seguranca
 *    5. Relatorio      - registro dos resultados de cada execucao (artefatos)
 *
 *  Principios aplicados:
 *    - Seguranca desde as primeiras etapas (shift-left): os scans rodam ANTES
 *      de qualquer publicacao e falhas criticas interrompem a pipeline.
 *    - Pipeline as code: este arquivo esta versionado no repositorio, ou seja,
 *      a configuracao da seguranca e revisavel, auditavel e reproduzivel.
 *    - Falha visivel: teste ou scan reprovado deixa a build VERMELHA; o
 *      relatorio da execucao e gerado mesmo em falha (para diagnostico).
 *
 *  Requisitos do agente Jenkins:
 *    - Node.js 20+ configurado como tool com o nome "node-20"
 *      (Manage Jenkins > Tools > NodeJS installations)
 *    - git, curl e tar no PATH; acesso a rede na 1a execucao
 *      (o Gitleaks e o Trivy sao baixados automaticamente se ausentes)
 *    - Agente Linux (em Windows, trocar os blocos `sh` por `bat`)
 * =============================================================================
 */

pipeline {
    agent any

    tools {
        nodejs 'node-20'
    }

    options {
        timestamps()                          // carimbo de tempo em cada log
        timeout(time: 30, unit: 'MINUTES')    // build travado nao prende o executor
        disableConcurrentBuilds()             // uma execucao por vez (evita corrida)
        buildDiscarder(logRotator(numToKeepStr: '20'))
    }

    triggers {
        githubPush()      // webhook: GitHub > Settings > Webhooks > eventos Push
    }

    environment {
        MONITOR_DIR     = 'monitoracao'
        DASHBOARD_DIR   = 'dashboard'
        GITLEAKS_VERSION = 'v8.21.2'   // binario pinado (revisar periodicamente)
        TRIVY_VERSION    = '0.77.0'    // binario pinado (o banco de dados e atualizado sozinho)
        // Estado das etapas para o relatorio da secao 5
        ETAPA1 = 'NAO EXECUTADA'
        ETAPA2 = 'NAO EXECUTADA'
        ETAPA3 = 'NAO EXECUTADA'
        ETAPA4 = 'NAO EXECUTADA'
        ETAPA5 = 'NAO EXECUTADA'
    }

    stages {

        // ---------------------------------------------------------------
        // Etapa 1 - Checkout: obter o codigo-fonte (integrar Jenkins ao repo)
        // ---------------------------------------------------------------
        stage('1. Checkout') {
            steps {
                catchError(buildResult: 'FAILURE', stageResult: 'FAILURE') {
                    checkout scm
                    sh 'git log -1 --oneline && git status --short | head -5 || true'
                    env.ETAPA1 = 'SUCESSO'
                }
            }
        }

        // ---------------------------------------------------------------
        // Etapa 2 - Build: construir/preparar a aplicacao
        // ---------------------------------------------------------------
        stage('2. Build') {
            steps {
                catchError(buildResult: 'FAILURE', stageResult: 'FAILURE') {
                    dir(env.MONITOR_DIR) {
                        sh 'npm ci'                      // instala dependencias do monitor
                    }
                    dir(env.DASHBOARD_DIR) {
                        sh 'npm ci'                      // instala dependencias do painel
                        sh 'npm run build'               // compila o TypeScript do painel
                    }
                    env.ETAPA2 = 'SUCESSO'
                }
            }
        }

        // ---------------------------------------------------------------
        // Etapa 3 - Testes: suíte automatizada completa
        // ---------------------------------------------------------------
        stage('3. Testes') {
            steps {
                catchError(buildResult: 'FAILURE', stageResult: 'FAILURE') {
                    dir(env.MONITOR_DIR) {
                        // navegadores do Playwright (cacheados entre execucoes)
                        sh 'npx playwright install --with-deps chromium'
                        // npm test = typecheck + 37 unit + 37 E2E
                        sh 'npm test'
                    }
                    env.ETAPA3 = 'SUCESSO'
                }
            }
        }

        // ---------------------------------------------------------------
        // Etapa 4 - Security Scan: 2 verificacoes automatizadas
        //   4.1 Gitleaks -> segredos/credenciais no codigo e no historico
        //   4.2 Trivy    -> vulnerabilidades e mas configuracoes (CRITICAL/HIGH)
        // Ambas reprovam a build (exit-code 1) => falha critica interrompe
        // ---------------------------------------------------------------
        stage('4. Security Scan') {
            stages {
                stage('4.1 Gitleaks (segredos)') {
                    steps {
                        catchError(buildResult: 'FAILURE', stageResult: 'FAILURE') {
                            sh '''
                                set -eu
                                if command -v gitleaks >/dev/null 2>&1; then
                                  GL=gitleaks
                                else
                                  echo "Baixando Gitleaks ${GITLEAKS_VERSION}..."
                                  curl -sSfL -o /tmp/gitleaks.tgz \\
                                    "https://github.com/gitleaks/gitleaks/releases/download/${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION#v}_linux_x64.tar.gz"
                                  tar -xzf /tmp/gitleaks.tgz -C /tmp gitleaks
                                  GL=/tmp/gitleaks
                                fi
                                "$GL" detect --redact \\
                                  --report-format json --report-path gitleaks-report.json \\
                                  --exit-code 1 .
                                echo "Gitleaks: nenhum segredo encontrado."
                            '''
                            env.ETAPA41 = 'SUCESSO'
                        }
                    }
                }
                stage('4.2 Trivy (vulnerabilidades)') {
                    steps {
                        catchError(buildResult: 'FAILURE', stageResult: 'FAILURE') {
                            sh '''
                                set -eu
                                if command -v trivy >/dev/null 2>&1; then
                                  TV=trivy
                                else
                                  echo "Baixando Trivy ${TRIVY_VERSION} (1a execucao baixa o banco de dados de CVEs)..."
                                  curl -sSfL -o /tmp/trivy.tgz \\
                                    "https://github.com/aquasecurity/trivy/releases/download/v${TRIVY_VERSION}/trivy_${TRIVY_VERSION}_Linux-64bit.tar.gz"
                                  tar -xzf /tmp/trivy.tgz -C /tmp trivy
                                  TV=/tmp/trivy
                                fi
                                "$TV" fs \\
                                  --severity CRITICAL,HIGH --ignore-unfixed \\
                                  --include-dev-deps \\
                                  --exit-code 1 \\
                                  --format sarif --output trivy-results.sarif .
                                echo "Trivy: nenhuma vulnerabilidade CRITICAL/HIGH."
                            '''
                            env.ETAPA42 = 'SUCESSO'
                        }
                    }
                }
            }
            post {
                success {
                    env.ETAPA4 = 'SUCESSO'
                }
            }
        }

        // ---------------------------------------------------------------
        // Etapa 5 - Relatorio: registrar os resultados da execucao
        //   Gera pipeline-report.md e arquiva os relatorios brutos
        //   (gitleaks-report.json e trivy-results.sarif) como artefatos.
        //   Executa mesmo quando as etapas anteriores falharam.
        // ---------------------------------------------------------------
        stage('5. Relatorio') {
            steps {
                script {
                    def achaGitleaks = sh(
                        script: 'if [ -f gitleaks-report.json ]; then grep -c "RuleID" gitleaks-report.json 2>/dev/null || echo 0; else echo "sem arquivo"; fi',
                        returnStdout: true
                    ).trim()
                    def achaTrivy = sh(
                        script: 'if [ -f trivy-results.sarif ]; then grep -c "ruleId" trivy-results.sarif 2>/dev/null || echo 0; else echo "sem arquivo"; fi',
                        returnStdout: true
                    ).trim()
                    def commit = sh(script: 'git rev-parse --short HEAD', returnStdout: true).trim()

                    def status41 = env.ETAPA41 ?: 'FALHOU'
                    def status42 = env.ETAPA42 ?: 'FALHOU'

                    writeFile file: 'pipeline-report.md', text: """
# Relatorio da pipeline DevSecOps - SimuWatch

| Campo | Valor |
|---|---|
| Execucao | ${env.BUILD_URL} (#${env.BUILD_NUMBER}) |
| Commit | ${commit} |
| Data (UTC) | ${java.time.ZonedDateTime.now(java.time.ZoneOffset.UTC)} |
| Resultado geral | **${currentBuild.currentResult}** |

## Etapas

| Etapa | Status |
|---|---|
| 1. Checkout | ${env.ETAPA1} |
| 2. Build | ${env.ETAPA2} |
| 3. Testes (typecheck + 37 unit + 37 E2E) | ${env.ETAPA3} |
| 4. Security Scan - Gitleaks (segredos) | ${status41} |
| 4. Security Scan - Trivy (vulnerabilidades) | ${status42} |
| 5. Relatorio | SUCESSO |

## Verificacoes de seguranca

- **Gitleaks** (segredos/credenciais): ${achaGitleaks == 'sem arquivo' ? 'relatorio nao gerado' : achaGitleaks + ' achado(s)'} - relatorio bruto: \`gitleaks-report.json\`
- **Trivy** (vulnerabilidades CRITICAL/HIGH): ${achaTrivy == 'sem arquivo' ? 'relatorio nao gerado' : achaTrivy + ' ocorrencia(s)'} - relatorio bruto: \`trivy-results.sarif\`
- Ambos reprovam a build com exit-code 1: falha critica interrompe a pipeline.

## Como acompanhar

- Log completo: ${env.BUILD_URL}console
- Artefatos desta execucao: ${env.BUILD_URL}artifact/
""".stripIndent()

                    env.ETAPA5 = 'SUCESSO'
                    sh 'cat pipeline-report.md'
                }
            }
        }
    }

    post {
        always {
            // Registra o resultado mesmo em falha (entregavel 5)
            archiveArtifacts artifacts: 'pipeline-report.md, gitleaks-report.json, trivy-results.sarif',
                             allowEmptyArchive: true, fingerprint: true
            echo "Resultado da build: ${currentBuild.currentResult} | Relatorio: ${env.BUILD_URL}artifact/"
        }
        failure {
            echo 'FALHA: revise o relatorio (pipeline-report.md) e o log da etapa vermelha.'
        }
    }
}
