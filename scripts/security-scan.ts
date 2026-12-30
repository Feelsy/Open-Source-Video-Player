import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

interface ScanFinding {
  severity: 'HIGH' | 'MEDIUM' | 'INFO';
  category: string;
  file: string;
  line?: number;
  message: string;
}

const ROOT = process.cwd();
const findings: ScanFinding[] = [];

function walkFiles(dir: string, exts: Set<string>): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === 'node_modules' ||
      entry.name === 'dist' ||
      entry.name === 'dev-dist' ||
      entry.name === '.git'
    ) {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, exts));
    } else if (exts.has(path.extname(entry.name))) {
      results.push(fullPath);
    }
  }
  return results;
}

function scanSourceFiles() {
  const files = [
    path.join(ROOT, 'server.ts'),
    path.join(ROOT, 'index.html'),
    path.join(ROOT, '.env.example'),
    ...walkFiles(path.join(ROOT, 'server'), new Set(['.ts', '.js', '.mjs'])),
    ...walkFiles(path.join(ROOT, 'scripts'), new Set(['.ts', '.js', '.mjs', '.py'])),
    ...walkFiles(path.join(ROOT, 'src'), new Set(['.ts', '.tsx', '.js', '.jsx'])),
  ].filter((f) => fs.existsSync(f));

  const secretPatterns: Array<{ name: string; re: RegExp; skipEnvExample?: boolean }> = [
    { name: 'Private Key Block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
    { name: 'AWS Access Key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
    { name: 'Stripe Live Secret Key', re: /\b(?:sk_live|rk_live)_[0-9a-zA-Z]{16,}\b/ },
    { name: 'GitHub Token', re: /\b(?:ghp|gho|ghu|ghs)_[0-9a-zA-Z]{24,}\b|\bgithub_pat_[0-9a-zA-Z_]{22,}\b/ },
    { name: 'Slack Token', re: /\bxox[baprs]-[0-9a-zA-Z-]{16,}\b/ },
    { name: 'Google API Key in code', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
    { name: 'Bearer Secret Token Literal', re: /\bBearer\s+[A-Za-z0-9._~+/=-]{40,}\b/ },
    { name: 'Hardcoded JWT Token', re: /\beyJ[A-Za-z0-9_-]{12,}\.eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b/ },
    { name: 'Generic API Secret Key', re: /\bsk-[A-Za-z0-9]{24,}\b/ },
  ];

  const dangerousSinkPatterns: Array<{ name: string; re: RegExp }> = [
    { name: 'dangerouslySetInnerHTML', re: /\bdangerouslySetInnerHTML\b/ },
    { name: 'innerHTML assignment', re: /\.innerHTML\s*=(?!\s*['"]['"]\s*;)/ },
    { name: 'outerHTML assignment', re: /\.outerHTML\s*=/ },
    { name: 'document.write sink', re: /\bdocument\.write\s*\(/ },
    { name: 'eval() execution', re: /\beval\s*\(/ },
    { name: 'new Function() execution', re: /\bnew\s+Function\s*\(/ },
    { name: 'JSX javascript: href', re: /href\s*=\s*["']\s*javascript:/i },
  ];

  const isScannerSelf = (rel: string) => rel.replace(/\\/g, '/') === 'scripts/security-scan.ts';

  for (const filePath of files) {
    const rel = path.relative(ROOT, filePath);
    if (isScannerSelf(rel)) continue;
    const isCodeFile = /\.(ts|tsx|js|jsx|mjs)$/.test(rel) && !rel.startsWith('scripts');
    const isEnvExample = path.basename(filePath) === '.env.example';
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);

    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (isEnvExample && trimmed && !trimmed.startsWith('#')) {
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx > 0) {
          const val = trimmed.slice(eqIdx + 1).trim();
          const key = trimmed.slice(0, eqIdx).trim();
          const unquoted = val.replace(/^["']|["']$/g, '');
          if (
            unquoted &&
            !unquoted.startsWith('<') &&
            !/^(?:MY_|YOUR_|EXAMPLE_|PLACEHOLDER_)/i.test(unquoted) &&
            !/your[_-]/i.test(unquoted) &&
            /SECRET|TOKEN|KEY|PASSWORD|PASSCODE|CREDENTIAL/i.test(key) &&
            unquoted.length >= 16
          ) {
            findings.push({
              severity: 'HIGH',
              category: 'Exposed Secret',
              file: rel,
              line: idx + 1,
              message: `Non-placeholder secret value found for ${key} in .env.example.`,
            });
          }
        }
      }

      for (const pat of secretPatterns) {
        if (pat.re.test(line)) {
          findings.push({
            severity: 'HIGH',
            category: 'Exposed Secret',
            file: rel,
            line: idx + 1,
            message: `Potential ${pat.name} detected.`,
          });
        }
      }

      if (isCodeFile) {
        for (const sink of dangerousSinkPatterns) {
          if (sink.re.test(line)) {
            findings.push({
              severity: 'HIGH',
              category: 'Unsafe Execution / DOM Sink',
              file: rel,
              line: idx + 1,
              message: `Detected ${sink.name}.`,
            });
          }
        }
      }
    });
  }

  return files.length;
}

function scanServerHardening() {
  const serverPath = path.join(ROOT, 'server.ts');
  if (!fs.existsSync(serverPath)) {
    findings.push({
      severity: 'HIGH',
      category: 'API Hardening',
      file: 'server.ts',
      message: 'Missing Express server entrypoint.',
    });
    return;
  }

  const content = fs.readFileSync(serverPath, 'utf8');
  const requiredChecks: Array<{ label: string; re: RegExp }> = [
    { label: 'Disable X-Powered-By header', re: /app\.disable\(\s*['"]x-powered-by['"]\s*\)/ },
    { label: 'Bounded JSON body limit', re: /express\.json\(\s*\{[^}]*limit\s*:/ },
    { label: 'Sliding-window API rate limiter', re: /createSlidingWindowLimiter/ },
    { label: 'SSRF DNS & private IP validation', re: /validatePublicHttpUrl/ },
    { label: 'Manual redirect hop re-validation', re: /redirect:\s*['"]manual['"]/ },
    { label: 'Security headers & CSP middleware', re: /Content-Security-Policy/ },
    { label: 'Prototype-pollution request sanitization', re: /stripDangerousKeys/ },
    { label: 'Source-map & dotfile static guard', re: /isBlockedStaticPath/ },
  ];

  for (const chk of requiredChecks) {
    if (!chk.re.test(content)) {
      findings.push({
        severity: 'HIGH',
        category: 'API Hardening',
        file: 'server.ts',
        message: `Missing safeguard: ${chk.label}.`,
      });
    }
  }
}

function scanBuildArtifacts() {
  const distDir = path.join(ROOT, 'dist');
  if (!fs.existsSync(distDir)) {
    findings.push({
      severity: 'INFO',
      category: 'Build Protection',
      file: 'dist',
      message: 'Production dist/ not built yet; skipping bundle artifact scan.',
    });
    return;
  }

  const distFiles = walkFiles(distDir, new Set(['.js', '.map', '.css', '.html']));
  const mapFiles = distFiles.filter((f) => f.endsWith('.map'));
  if (mapFiles.length > 0) {
    findings.push({
      severity: 'HIGH',
      category: 'Source Map Exposure',
      file: path.relative(ROOT, mapFiles[0]),
      message: `Found ${mapFiles.length} source map (.map) files in dist/.`,
    });
  }

  const appEntries = distFiles.filter(
    (f) => path.basename(f).startsWith('v-') && f.endsWith('.js')
  );
  if (appEntries.length === 0) {
    findings.push({
      severity: 'MEDIUM',
      category: 'Source Protection',
      file: 'dist/assets',
      message: 'Expected hashed app entry bundle (v-*.js) in dist/assets.',
    });
  } else {
    for (const jsFile of appEntries) {
      const code = fs.readFileSync(jsFile, 'utf8');
      if (code.includes('sourceMappingURL=')) {
        findings.push({
          severity: 'HIGH',
          category: 'Source Map Exposure',
          file: path.relative(ROOT, jsFile),
          message: 'Found inline sourceMappingURL reference in built bundle.',
        });
      }
      if (!code.includes('atob(') || !code.includes('TextDecoder')) {
        findings.push({
          severity: 'MEDIUM',
          category: 'Obfuscation Check',
          file: path.relative(ROOT, jsFile),
          message: 'Expected Base64 string-table obfuscation decoder in production app chunk.',
        });
      }
    }
  }
}

function scanLockfile() {
  const pkgPath = path.join(ROOT, 'package.json');
  const bunLock = path.join(ROOT, 'bun.lock');
  const bunLockBin = path.join(ROOT, 'bun.lockb');
  const npmLock = path.join(ROOT, 'package-lock.json');

  if (!fs.existsSync(pkgPath)) {
    findings.push({
      severity: 'HIGH',
      category: 'Lockfile Check',
      file: 'package.json',
      message: 'Missing package.json manifest.',
    });
    return;
  }

  let pkg: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as typeof pkg;
  } catch {
    findings.push({
      severity: 'HIGH',
      category: 'Lockfile Check',
      file: 'package.json',
      message: 'package.json is not valid JSON.',
    });
    return;
  }

  const declared = Object.keys({
    ...(pkg.dependencies || {}),
    ...(pkg.devDependencies || {}),
  });

  const hasBun = fs.existsSync(bunLock);
  const hasBunBin = fs.existsSync(bunLockBin);
  const hasNpm = fs.existsSync(npmLock);

  if (!hasBun && !hasBunBin && !hasNpm) {
    findings.push({
      severity: 'HIGH',
      category: 'Lockfile Check',
      file: 'package.json',
      message: 'No lockfile found (expected bun.lock or package-lock.json).',
    });
    return;
  }

  if (hasBun) {
    const content = fs.readFileSync(bunLock, 'utf8');
    if (content.trim().length < 20) {
      findings.push({
        severity: 'HIGH',
        category: 'Lockfile Check',
        file: 'bun.lock',
        message: 'bun.lock appears empty or truncated.',
      });
      return;
    }
    const missing = declared.filter((dep) => !content.includes(`"${dep}"`));
    if (missing.length > 0) {
      findings.push({
        severity: 'HIGH',
        category: 'Lockfile Check',
        file: 'bun.lock',
        message: `Declared package(s) missing from bun.lock: ${missing.slice(0, 8).join(', ')}.`,
      });
    } else {
      findings.push({
        severity: 'INFO',
        category: 'Lockfile Check',
        file: 'bun.lock',
        message: `All ${declared.length} declared package(s) are locked in bun.lock.`,
      });
    }
  } else if (hasNpm) {
    try {
      const lock = JSON.parse(fs.readFileSync(npmLock, 'utf8')) as {
        packages?: Record<string, unknown>;
      };
      const rootEntry = lock.packages?.[''] as
        | { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
        | undefined;
      const lockedNames = new Set(
        Object.keys({
          ...(rootEntry?.dependencies || {}),
          ...(rootEntry?.devDependencies || {}),
        })
      );
      const missing = declared.filter((dep) => !lockedNames.has(dep));
      if (missing.length > 0) {
        findings.push({
          severity: 'HIGH',
          category: 'Lockfile Check',
          file: 'package-lock.json',
          message: `Declared package(s) missing from package-lock.json: ${missing.slice(0, 8).join(', ')}.`,
        });
      } else {
        findings.push({
          severity: 'INFO',
          category: 'Lockfile Check',
          file: 'package-lock.json',
          message: `All ${declared.length} declared package(s) are locked in package-lock.json.`,
        });
      }
    } catch {
      findings.push({
        severity: 'HIGH',
        category: 'Lockfile Check',
        file: 'package-lock.json',
        message: 'package-lock.json is not valid JSON.',
      });
    }
  }
}

function scanDependencies() {
  const bunLock = path.join(ROOT, 'bun.lock');
  const npmLock = path.join(ROOT, 'package-lock.json');

  if (fs.existsSync(bunLock)) {
    let output = '';
    try {
      output = execSync('bun audit', {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      output = String((err as { stdout?: string })?.stdout || '') + '\n' + String((err as { stderr?: string })?.stderr || '');
    }
    const clean = output.trim();
    if (/\b(critical|high)\s*:/i.test(clean) || /\(\d+\s+(critical|high)/i.test(clean) || /\b\d+\s+(critical|high)\b/i.test(clean)) {
      findings.push({
        severity: 'HIGH',
        category: 'Dependency Audit',
        file: 'bun.lock',
        message: `bun audit reported high or critical vulnerability:\n${clean.slice(0, 1200)}`,
      });
    } else if (/\bmoderate\b/i.test(clean)) {
      const summaryLine =
        clean.split('\n').find((line) => /\bvulnerabilit/i.test(line)) ||
        clean.split('\n').find((line) => /\bmoderate\b/i.test(line)) ||
        'Moderate advisory reported by bun audit.';
      findings.push({
        severity: 'MEDIUM',
        category: 'Dependency Audit',
        file: 'bun.lock',
        message: summaryLine.trim(),
      });
    } else if (clean) {
      findings.push({
        severity: 'INFO',
        category: 'Dependency Audit',
        file: 'bun.lock',
        message: clean.split('\n').filter(Boolean).slice(-1).join(' '),
      });
    }
  } else if (fs.existsSync(npmLock)) {
    try {
      execSync('npm audit --audit-level=high', { cwd: ROOT, stdio: 'pipe' });
      findings.push({
        severity: 'INFO',
        category: 'Dependency Audit',
        file: 'package-lock.json',
        message: 'npm audit found 0 high/critical vulnerabilities.',
      });
    } catch {
      findings.push({
        severity: 'HIGH',
        category: 'Dependency Audit',
        file: 'package-lock.json',
        message: 'npm audit reported high or critical vulnerabilities.',
      });
    }
  }
}

const fileCount = scanSourceFiles();
scanServerHardening();
scanBuildArtifacts();
scanLockfile();
scanDependencies();

const highItems = findings.filter((f) => f.severity === 'HIGH');
const mediumItems = findings.filter((f) => f.severity === 'MEDIUM');
const infoItems = findings.filter((f) => f.severity === 'INFO');

console.log(`Velox Security Scanner: scanned ${fileCount} file(s).`);
for (const item of infoItems) {
  console.log(`[INFO] (${item.category}) ${item.file}: ${item.message}`);
}
for (const item of mediumItems) {
  console.warn(
    `[MEDIUM] (${item.category}) ${item.file}${item.line ? `:${item.line}` : ''}: ${item.message}`
  );
}
for (const item of highItems) {
  console.error(
    `[HIGH] (${item.category}) ${item.file}${item.line ? `:${item.line}` : ''}: ${item.message}`
  );
}

if (highItems.length > 0) {
  console.error(`Release security gate failed with ${highItems.length} HIGH finding(s).`);
  process.exit(1);
}

console.log(
  `VELOX_SECURITY_SCAN_PASSED (0 HIGH, ${mediumItems.length} MEDIUM advisory warning(s)).`
);
