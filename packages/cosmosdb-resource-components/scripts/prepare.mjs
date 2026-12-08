// `prepare` runs on this repo's own `npm install` and `npm pack`. The generator is not shipped in the published
// tarball, so skip quietly if npm ever runs this hook inside a consumer's install.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const generator = fileURLToPath(new URL('../utils/generateI18nKeys.mjs', import.meta.url));
if (existsSync(generator)) {
    const result = spawnSync(process.execPath, [generator], { stdio: 'inherit' });
    process.exit(result.status ?? 1);
}
