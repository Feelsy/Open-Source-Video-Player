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
    ...walkFiles(path.join(ROOT, 'src'), new Set(['.ts', '.tsx', '.js', '.jsx'])),
  ].filter((f) => fs.existsSync(f));

  const secretPatterns: Array<{ name: string; re: RegExp }> = [
    { name: 'Private Key Block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
    { name: 'AWS Access Key', re: /\bAKIA[0-9A-Z]{16}\b/ },
    { name: 'Stripe Live Secret Key', re: /\bsk_live_[0-9a-zA-Z]{16,}\b/ },
    { name: 'GitHub PAT', re: /\bghp_[0-9a-zA-Z]{24,}\b/ },
    { name: 'Slack Token', re: /\bxox[baprs]-[0-9a-zA-Z-]{16,}\b/ },
  ];

  const dangerousSinkPatterns: Array<{ name: string; re: RegExp }> = [
    { name: 'dangerouslySetInnerHTML', re: /\bdangerouslySetInnerHTML\b/ },
    { name: 'innerHTML assignment', re: /\.innerHTML\s*=/ },
    { name: 'outerHTML assignment', re: /\.outerHTML\s*=/ },
    { name: 'document.write sink', re: /\bdocument\.write\s*\(/ },
    { name: 'eval() execution', re: /\beval\s*\(/ },
    { name: 'new Function() execution', re: /\bnew\s+Function\s*\(/ },
    { name: 'JSX javascript: href', re: /href\s*=\s*["']\s*javascript:/i },
  ];

  for (const filePath of files) {
    const rel = path.relative(ROOT, filePath);
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);

    lines.forEach((line, idx) => {
      for (const pat of secretPatterns) {
        if (pat.re.test(line)) {
          findings.push({
            severity: 'HIGH',
            category: 'Exposed Secret',
            file: rel,
            line: idx + 1,
            message: `Potential ${pat.name} detected in source file.`,
          });
        }
      }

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

function scanDependencies() {
  const bunLock = path.join(ROOT, 'bun.lock');
  const npmLock = path.join(ROOT, 'package-lock.json');

  if (fs.existsSync(bunLock)) {
    try {
      const out = execSync('bun audit', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      if (/\b(critical|high)\b/i.test(out)) {
        findings.push({
          severity: 'HIGH',
          category: 'Dependency Audit',
          file: 'bun.lock',
          message: `bun audit reported high/critical advisory:\n${out.trim()}`,
        });
      } else if (out.trim()) {
        findings.push({
          severity: 'INFO',
          category: 'Dependency Audit',
          file: 'bun.lock',
          message: out.trim().split('\n').slice(-2).join(' '),
        });
      }
    } catch (err) {
      const stdout = String((err as { stdout?: string })?.stdout || '');
      if (/\b(critical|high)\b/i.test(stdout)) {
        findings.push({
          severity: 'HIGH',
          category: 'Dependency Audit',
          file: 'bun.lock',
          message: `bun audit reported high/critical advisory:\n${stdout.trim()}`,
        });
      } else if (stdout.trim()) {
        findings.push({
          severity: 'INFO',
          category: 'Dependency Audit',
          file: 'bun.lock',
          message: stdout.trim().split('\n').slice(-2).join(' '),
        });
      }
    }
  } else if (fs.existsSync(npmLock)) {
    try {
      execSync('npm audit --audit-level=high', { cwd: ROOT, stdio: 'pipe' });
    } catch {
      findings.push({
        severity: 'HIGH',
        category: 'Dependency Audit',
        file: 'package-lock.json',
        message: 'npm audit reported high/critical vulnerabilities.',
      });
    }
  }
}

const fileCount = scanSourceFiles();
scanServerHardening();
scanBuildArtifacts();
scanDependencies();

const highOrMedium = findings.filter((f) => f.severity === 'HIGH' || f.severity === 'MEDIUM');
const infoItems = findings.filter((f) => f.severity === 'INFO');

console.log(`Velox Security Scanner: scanned ${fileCount} source files.`);
for (const item of infoItems) {
  console.log(`[INFO] (${item.category}) ${item.file}: ${item.message}`);
}
for (const item of highOrMedium) {
  console.error(
    `[${item.severity}] (${item.category}) ${item.file}${item.line ? `:${item.line}` : ''}: ${item.message}`
  );
}

if (highOrMedium.length > 0) {
  console.error(`Security scan failed with ${highOrMedium.length} actionable finding(s).`);
  process.exit(1);
}

console.log('VELOX_SECURITY_SCAN_PASSED (0 actionable findings).');
