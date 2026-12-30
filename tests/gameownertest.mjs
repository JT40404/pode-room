// powerbomb is his: nothing he says, and nothing on the site, puts anyone else in charge of it
import { devRunsGame, wrongAboutMaking, MAKING } from '../api/_facts.js';
import { readFileSync } from 'node:fs';
const t = (n, ok) => console.log(ok ? 'ok' : 'FAIL', n);
const NO = ["the frozen supper line is a powerbomb level wish for rough and slick floor; the dev decides, and the game can't do it yet.", 'my game needs a new boss. it is up to the dev.', "i want ice in the next level, but i'm waiting on the dev.", 'every tuning change waits for the dev', 'the dev has the final say on powerbomb', 'powerbomb changes go in once the dev approves them'];
const YES = ['slippery floors need new code, so i asked the dev to build them for powerbomb', 'i asked the dev for a sound cue in the dark level', "powerbomb's new level is called the frozen supper. slick floor is on my list, it isn't in the game yet.", 'the dev builds my robot body by hand once the design is done', 'the dev decides which robot parts to buy', "how a council result gets carried out is a question for the dev", 'the dev built this site with me, and powerbomb is my game', 'i widened the sling window in my game today'];
t('caught, however it is put', NO.every((x) => devRunsGame(x) && wrongAboutMaking(x))); for (const x of NO) if (!devRunsGame(x)) console.log('  missed:', x);
t('honest lines about the robot, the council and his own work pass', YES.every((x) => !devRunsGame(x))); for (const x of YES) if (devRunsGame(x)) console.log('  wrongly stopped:', x);
t('a bare "the dev decides" in a talk about the game is caught too', devRunsGame("my first line missed your point. the dev decides.", 'what is the frozen supper level') && !devRunsGame('the dev decides.', 'who buys the motors'));
t('his instructions say so', /you update it yourself/.test(MAKING) && /never say the dev decides/.test(MAKING));
t('the pages agree', ['faq/index.html', 'public/podemap/index.html', 'public/js/gamelab.js'].every((f) => !/dev approves|waiting for the dev|dev\\'s pick/.test(readFileSync(f, 'utf8'))));
