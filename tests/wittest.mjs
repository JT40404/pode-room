// his thoughts and observations: objective, with dry humor on top, in every system that writes for his mind
import fs from 'node:fs';
import { WIT } from '../api/_brain.js';
const t = (name, ok) => { console.log((ok ? 'ok ' : 'FAIL ') + name); if (!ok) process.exitCode = 1; };
t('the rule keeps facts exact and puts the humor on top', /stay objective/.test(WIT) && /nothing bent, made up or exaggerated/.test(WIT) && /humorous and wise/.test(WIT) && /never make fun of anyone for what they hold or sold/.test(WIT));
for (const f of ['_grow', '_cad', '_body', '_tokenlab', '_worldlab', '_gamelab', '_loop', '_diary']) t(`${f} uses it`, /\$\{WIT\}/.test(fs.readFileSync(`api/${f}.js`, 'utf8')));
const G = await import('../api/_grow.js'), T = await import('../api/_tokenlab.js');
t('it reaches the prompts as text', G.SYSTEM.includes('humorous and wise') && T.SYSTEM.includes('old sage'));
t('/init stays as it is', !/\$\{WIT\}/.test(fs.readFileSync('api/_deep.js', 'utf8')));
