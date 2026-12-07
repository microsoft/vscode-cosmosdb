import { Extractor, ExtractorConfig } from '@microsoft/api-extractor';
// Runs every api-extractor/api-extractor.<entry>.json config (except the shared base) against dist/.
//   node scripts/api-extractor.mjs [--local] [entry ...]
// Without --local the committed reports in api-extractor/reports must match the built declarations.
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const configDir = new URL('../api-extractor/', import.meta.url);
const args = process.argv.slice(2);
const localBuild = args.includes('--local');
const requested = args.filter((arg) => !arg.startsWith('--'));

const entries = readdirSync(configDir)
    .map((file) => /^api-extractor\.(.+)\.json$/.exec(file)?.[1])
    .filter((entry) => entry && entry !== 'base')
    .sort();

const unknown = requested.filter((entry) => !entries.includes(entry));
if (unknown.length > 0) {
    console.error(`Unknown entry: ${unknown.join(', ')}. Available: ${entries.join(', ')}`);
    process.exit(1);
}

let failed = 0;
for (const entry of entries.filter((name) => requested.length === 0 || requested.includes(name))) {
    console.log(`\n=== api-extractor: ${entry} ===`);
    const configPath = fileURLToPath(new URL(`api-extractor.${entry}.json`, configDir));
    const result = Extractor.invoke(ExtractorConfig.loadFileAndPrepare(configPath), { localBuild });
    if (!result.succeeded) {
        failed++;
    }
}

process.exit(failed === 0 ? 0 : 1);
