// Usage: node scripts/make-brief.mjs [out.json]   (default: brief.json)
import { writeFile } from 'node:fs/promises';
import { getSignals } from '../src/sec.js';
import { buildBrief } from '../src/brief.js';
const out = process.argv[2] || 'brief.json';
const brief = buildBrief(await getSignals({ force: true }));
await writeFile(out, JSON.stringify(brief, null, 2) + '\n');
console.log(`${out}: ${brief.signals.length} signals, scanned ${brief.scanned_count}, source ${brief.data_source}`);
