import fs from 'node:fs';

// Client modules embedded verbatim into the single deployable gas/Code.gs. Each source must be import-free.
const blocks = [
	{ source: '../js/logic/canonical_json.js', name: 'CANONICAL JSON' },
	{ source: '../js/logic/data_integrity.js', name: 'DATA INTEGRITY' }
];
const gasPath = new URL('../gas/Code.gs', import.meta.url);
const check = process.argv.includes('--check');
let gas = fs.readFileSync(gasPath, 'utf8');
let stale = false;
for (const { source, name } of blocks) {
	const text = fs.readFileSync(new URL(source, import.meta.url), 'utf8');
	if (/^import /m.test(text)) throw new Error(`${source} must not import other modules to be embedded into GAS`);
	const start = `// BEGIN GENERATED ${name}`, end = `// END GENERATED ${name}`;
	const block = `${start}\n${text.replace(/^export /gm, '').trim()}\n${end}`;
	const existing = gas.match(new RegExp(`${start}[\\s\\S]*?${end}`));
	if (existing?.[0] === block) continue;
	stale = true;
	if (!check) gas = existing ? gas.replace(existing[0], block) : gas.replace('// Export for Node testing environment', `${block}\n\n// Export for Node testing environment`);
}
if (check && stale) { process.stderr.write('GAS generated blocks are out of sync. Run node scripts/sync_gas_integrity.mjs\n'); process.exit(1); }
if (!check && stale) fs.writeFileSync(gasPath, gas);
