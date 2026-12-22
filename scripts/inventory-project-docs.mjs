import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.cwd();
const output = path.join(root, 'docs', 'project-file-inventory.md');
const docs = [], agents = [], excluded = [], errors = [], stats = new Map();
const skip = name => ['node_modules', '.git', '.dotnet', '.local-tools', '.tmp', '.test-temp', '.project-verification', 'dist', 'coverage', 'target', 'calculator-target', 'rebuild-temp', 'bin', 'obj'].includes(name) || /^rebuild-target/.test(name) || /^target-/.test(name) || /^github-pages-site/.test(name);
function walk(dir) {
  let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { errors.push(`${dir}: ${e.message}`); return; }
  for (const e of entries) {
    const abs = path.join(dir, e.name), rel = path.relative(root, abs).replaceAll('\\', '/');
    if (e.isSymbolicLink()) { excluded.push({path: rel, reason:'symbolic link; not followed'}); continue; }
    if (e.isDirectory()) {
      if (skip(e.name) || rel === 'src-tauri/gen' || rel === 'docs/verification') { excluded.push({path:rel, reason:'dependency/toolchain/cache/generated or transient output'}); continue; }
      walk(abs); continue;
    }
    if (!e.isFile()) continue;
    let s; try { s = fs.statSync(abs); } catch (err) { errors.push(`${rel}: ${err.message}`); continue; }
    const top = rel.split('/')[0]; stats.set(top, (stats.get(top) || 0) + s.size);
    const item = {path:rel, bytes:s.size, url:pathToFileURL(abs).href};
    const isAgent = /^(agents?|claude|gemini|copilot-instructions|instructions|contributing)(\.(md|markdown|txt|rst|adoc))?$/i.test(e.name) || /\.(instructions|agent)\.md$/i.test(e.name) || /^(\.cursorrules|\.clinerules|\.aider\.conf\.yml|\.mcp\.json|mcp\.json)$/i.test(e.name) || /(^|\/)(\.github\/(agents|instructions|prompts)|\.claude|\.cursor|\.agents|\.codex)\//i.test(rel);
    const isDoc = /\.(md|markdown|mdx|rst|adoc|txt)$/i.test(e.name) || /^(readme|description|license|copying|changelog|authors)(\..*)?$/i.test(e.name);
    if (isAgent) agents.push(item);
    if (isDoc && abs !== output) docs.push(item);
  }
}
walk(root);
docs.sort((a,b)=>a.path.localeCompare(b.path)); agents.sort((a,b)=>a.path.localeCompare(b.path));
const historical = x => /^(artifacts|remediation-backups|docs\/history)\//.test(x.path) || /^docs\/performance\/baseline-source-/.test(x.path);
const live = docs.filter(x=>!historical(x));
const archived = docs.filter(historical);
const link = item => `[${item.path.replaceAll('[','\\[').replaceAll(']','\\]')}](${item.url})`;
let text = `# Project description and agent-file inventory\n\n## Scope\n\nFilesystem inventory generated from this project copy. “Description files” means project-owned Markdown/MDX, reStructuredText, AsciiDoc, plain text, and README/description/license/changelog-style filenames. Agent instructions/configuration are identified by conventional names and agent configuration locations. This is a filename inventory, not a claim that every historical file has been read or that every plain-text file is prose. Application descriptions embedded in TypeScript/Rust/JSON or PDFs are not exhaustively classified as documentation.\n\nDependencies, installed tools, compiled output, deployment output, test/transient directories, and symbolic links are excluded as listed below. Archived first-party copies in artifacts/backups **are included** and separately labeled. No Git metadata was available; tracked/untracked status cannot be established. Counts exclude this generated inventory itself and are a snapshot, not a live index. “Live-tree” below means outside known snapshots, not a guarantee of current authority.\n\n## Summary\n\n- **${docs.length} description/documentation files** in the scanned project-owned scope.\n- **${live.length} live-tree documentation/text files** (some are historical proposals).\n- **${archived.length} documentation/text files in historical snapshots/backups**.\n- **${agents.length} project agent/contributor instruction/configuration matches**; overlaps with documentation are intentional.\n- **${excluded.length} excluded trees/links**.\n- **${errors.length} filesystem read errors**.\n\nThis is a current-location inventory, not an authorship assessment. The inventory itself is not included in its own count. See the [cleanup execution record](${pathToFileURL(path.join(root,'docs','maintenance','cleanup-execution.md')).href}) and [reading-material catalog](${pathToFileURL(path.join(root,'docs','reading-material','README.md')).href}); the [original cleanup proposal](${pathToFileURL(path.join(root,'docs','project-cleanup-plan.md')).href}) retains historical audit evidence.\n\n## Project agent instructions and configurations\n\n`;
text += agents.length ? agents.map(x=>`- ${link(x)} — ${x.bytes.toLocaleString('en-US')} bytes`).join('\n')+'\n' : 'No conventional matches found.\n';
text += '\n## Agent instructions outside the project\n\nLocal/global instructions depend on the active AI harness and computer; no maintainer-specific path is assumed. Skill/package instructions outside the project are tool configuration, not this application\'s documentation, and are not recursively inventoried. Inspect your own harness separately when needed.\n';
text += '\n## Live-tree documentation and text files\n\n';
for (const x of live) text += `- ${link(x)} — ${x.bytes.toLocaleString('en-US')} bytes\n`;
text += '\n## Historical snapshot and backup documentation\n\nThese are preserved copies, not active source or authoritative guidance. Do not modify or delete them merely because they duplicate names.\n\n';
for (const x of archived) text += `- ${link(x)} — ${x.bytes.toLocaleString('en-US')} bytes\n`;
text += '\n## Excluded generated/dependency/transient trees and links\n\nThis inventory makes no claim to list documentation inside these trees. Deployment copies can contain license/readme duplicates and must be assessed separately before removal.\n\n';
for (const x of excluded.sort((a,b)=>a.path.localeCompare(b.path))) text += `- [${x.path}](${pathToFileURL(path.join(root,x.path)).href}) — ${x.reason}\n`;
text += '\n## Largest scanned root groups (partial logical bytes)\n\nThese figures include scanned non-document files but **exclude the trees above**, so they are not total project size, allocated disk usage, or promised cleanup savings. Historical snapshots may be nested within these groups; do not add overlapping figures from other reports.\n\n';
for (const [p,size] of [...stats].sort((a,b)=>b[1]-a[1]).slice(0,15)) text += `- [${p}](${pathToFileURL(path.join(root,p)).href}) — ${(size/1024/1024).toFixed(2)} MiB\n`;
text += '\n## Errors and limitations\n\n'+(errors.length?errors.map(e=>`- ${e}`).join('\n'):'No filesystem read errors were reported within the scanned scope.')+'\n';
fs.writeFileSync(output,text);
console.log(JSON.stringify({docs:docs.length,live:live.length,archived:archived.length,agents,excluded:excluded.length,errors,rootGroups:[...stats].sort((a,b)=>b[1]-a[1]).slice(0,15),output:pathToFileURL(output).href},null,2));
