import { lstatSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, 'docs', 'reading-material');
mkdirSync(output, { recursive: true });
const excludedNames = new Set(['node_modules', '.git', '.dotnet', '.local-tools', '.tmp', '.test-temp', '.project-verification', '.codex-remote-attachments', 'dist', 'coverage', 'target', 'calculator-target', 'bin', 'obj', 'artifacts', 'remediation-backups']);
const excluded: Array<{ path: string; reason: string }> = [];
const files: Array<{ path: string; url: string; bytes: number; modifiedAt: string; category: string; authorship: 'unknown' }> = [];
const errors: string[] = [];
const prose = new Set(['.md', '.mdx', '.markdown', '.txt', '.rst', '.adoc']);
const references = new Set(['.pdf', '.doc', '.docx', '.odt', '.rtf']);
const code = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.rs', '.cs', '.py', '.ps1', '.css', '.html', '.sql', '.sh']);
function category(rel: string, name: string): string {
  if (/^(?:AGENTS|CLAUDE|GEMINI|copilot-instructions)\.md$/i.test(name) || /(?:^|\/)\.(?:agents|claude|cursor)\//.test(rel)) return 'agent-instructions';
  if (rel.startsWith('team-rules/') || references.has(extname(name).toLowerCase())) return 'reference-reading';
  if (rel.startsWith('docs/history/') && prose.has(extname(name).toLowerCase())) return 'historical-reading';
  if (prose.has(extname(name).toLowerCase()) || /^(?:readme|license|copying|changelog)(?:\.|$)/i.test(name)) return 'documentation-or-text';
  if (code.has(extname(name).toLowerCase())) return 'source-code-or-presentation';
  return 'configuration-data-or-asset';
}
function walk(directory: string) {
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(directory, entry.name);
    const rel = relative(root, path).split(sep).join('/');
    if (rel === 'docs/reading-material' || rel === 'nul') {
      excluded.push({ path: rel, reason: 'Generated inventory outputs, or reserved-name shell artifact; not evidence of authorship.' });
      continue;
    }
    if (lstatSync(path).isSymbolicLink()) { excluded.push({ path: rel, reason: 'Symbolic link/junction not followed.' }); continue; }
    if (entry.isDirectory()) {
      if (excludedNames.has(entry.name) || /^github-pages-site(?:-|$)/.test(entry.name) || /^rebuild-(?:target|temp)/.test(entry.name) || /^target-/.test(entry.name) || rel === 'src-tauri/gen' || rel === 'docs/verification' || rel.startsWith('docs/performance/baseline-source-')) {
        excluded.push({ path: rel, reason: 'Dependency, toolchain, generated output, transient work or preserved historical snapshot; inspect its owning manifest separately.' });
      } else walk(path);
    } else if (entry.isFile()) {
      try {
        const stat = statSync(path);
        files.push({ path: rel, url: pathToFileURL(path).href, bytes: stat.size, modifiedAt: stat.mtime.toISOString(), category: category(rel, entry.name), authorship: 'unknown' });
      } catch (error) { errors.push(`${rel}: ${String(error)}`); }
    }
  }
}
walk(root);
const reading = files.filter(file => ['reference-reading', 'historical-reading', 'documentation-or-text'].includes(file.category));
const agents = files.filter(file => file.category === 'agent-instructions');
const link = (file: { path: string; url: string }) => `[${file.path.replaceAll('[', '\\[').replaceAll(']', '\\]')}](${file.url})`;
const heading = new Map([
  ['documentation-or-text', 'Documentation and plain text'],
  ['historical-reading', 'Historical plans and decision transcripts'],
  ['reference-reading', 'Reference rules and documents'],
]);
let text = '# Reading-material catalog — authorship unverified\n\n';
text += 'This is a separate human-facing catalog, **not a folder of files proven human-authored**. Files remain at their canonical locations so application imports, provenance and documentation links keep working. Root plans/question transcripts are physically organized in the historical area. Further authorship-based moves await the user’s clarification.\n\n';
text += `Generated ${new Date().toISOString()}. The first-party live-tree scan found **${files.length} files**, including **${reading.length} documentation/text/reference candidates** and **${agents.length} agent-instruction files**. Every file’s authorship is explicitly **unknown**. Classification is by location/extension and includes generated reports or machine-assisted text; it does not certify that a file was written by a person.\n\n`;
text += `- [Machine-readable first-party inventory](${pathToFileURL(join(output, 'file-inventory.json')).href}) lists source, configuration, assets and reading material separately.\n- [Current documentation index](${pathToFileURL(join(root, 'docs', 'README.md')).href}) identifies authoritative contracts.\n- [Historical index](${pathToFileURL(join(root, 'docs', 'history', 'README.md')).href}) explains preserved older plans.\n- [Cleanup execution record](${pathToFileURL(join(root, 'docs', 'maintenance', 'cleanup-execution.md')).href}) records moves, backup and verification.\n\n`;
for (const [kind, title] of heading) {
  text += `## ${title}\n\n`;
  for (const file of reading.filter(file => file.category === kind)) text += `- ${link(file)} — ${file.bytes.toLocaleString('en-US')} bytes; authorship unknown.\n`;
  text += '\n';
}
text += '## Agent-only instructions — kept separate\n\n';
for (const file of agents) text += `- ${link(file)} — agent policy, not a human-author attribution.\n`;
text += '\n## Scope and limitations\n\nDependencies, installed tools, build/deployment outputs, temporary work, attachments and historical source/evidence copies are excluded explicitly in the JSON manifest. Historical snapshots can contain additional text; this catalog does not claim they were authored by AI or that all personally written files have been identified. File modification times, extensions and writing style are not authorship evidence. No PDF, rule reference, code file, configuration or database is moved by this generator.\n';
writeFileSync(join(output, 'README.md'), text);
writeFileSync(join(output, 'file-inventory.json'), JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), root, authorshipPolicy: 'Unknown without external evidence; never inferred from writing style or file type.', scope: 'First-party live tree; generated/dependency/snapshot exclusions listed explicitly.', counts: { files: files.length, reading: reading.length, agents: agents.length }, files, excluded, errors }, null, 2));
console.log(JSON.stringify({ files: files.length, reading: reading.length, agents: agents.length, errors, output: pathToFileURL(output).href }, null, 2));
