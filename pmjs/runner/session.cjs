'use strict';

const sessionProcess = process;
if (sessionProcess.send) {
  // Without its supervisor nothing would reload, stop or wait for this game (upstream PMJS eedfd6b).
  sessionProcess.once('disconnect', () => {
    try { require('node:fs').writeSync(2, '[pmjs] Supervisor connection lost; stopping session\n'); } catch (_) {}
    sessionProcess.exit(1);
  });
  const { run } = require('./index.cjs');
  sessionProcess.once('message', async options => {
    try {
      const result = await run({ ...options, supervised: true });
      sessionProcess.send({ type: 'pmjs-session-complete', reload: !!(result && result.reload) }, error => {
        if (error) console.error(error);
        sessionProcess.exit(error ? 1 : 0);
      });
    } catch (error) {
      console.error(error && error.stack || error);
      sessionProcess.exit(1);
    }
  });
} else {
  // Started by pmjs run in its own place (process.execve), with the options as JSON: no supervisor
  // process waits beside the game. A reload replaces this process with a fresh copy of itself, a
  // clean session as the supervisor would start (TuxTavern).
  const { run } = require('./index.cjs');
  run({ ...JSON.parse(sessionProcess.argv[2]), supervised: true }).then(result => {
    if (result && result.reload) {
      sessionProcess.execve(sessionProcess.execPath,
        [sessionProcess.execPath, ...sessionProcess.execArgv, __filename, sessionProcess.argv[2]], sessionProcess.env);
    }
    sessionProcess.exit(0);
  }, error => {
    console.error(error && error.stack || error);
    sessionProcess.exit(1);
  });
}
