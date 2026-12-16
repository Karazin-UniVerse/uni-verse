const fs = require('node:fs');

const [command, ...args] = process.argv.slice(2);
const file = process.env.DEPLOY_TEST_STATE;
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
const failure = process.env.DEPLOY_TEST_FAILURE;
const reads = command === 'ssh' || (command === 'docker' && args[0] === 'login');
const stdin = reads ? fs.readFileSync(0, 'utf8') : '';

state.calls.push({ command, args, stdin, imageTag: process.env.IMAGE_TAG ?? null });

function finish(code = 0, output = '') {
  fs.writeFileSync(file, JSON.stringify(state));
  process.stdout.write(output);
  process.exit(code);
}

if (command === 'git') {
  const sha = process.env.DEPLOY_TEST_LATEST_SHA || process.env.GITHUB_SHA;

  finish(0, `${sha}\trefs/heads/develop\n`);
}

if (command === 'ssh') {
  finish(failure === 'ssh' ? 1 : 0);
}

if (command === 'curl') {
  const output = args[args.indexOf('--output') + 1];
  const url = args.at(-1);

  if (failure === 'backend-probe' && url.startsWith(process.env.NEXT_PUBLIC_API_URL)) finish(22);

  // MSYS bash on Windows hands /dev/null to node as "nul".
  if (!['/dev/null', 'nul'].includes(output)) fs.writeFileSync(output, `downloaded ${url}\n`);

  finish(0);
}

if (command === 'docker') {
  const action = args[0] === 'compose' ? args[1] : args[0];
  const failsHere =
    process.env.IMAGE_TAG === process.env.DEPLOY_TEST_FAILING_TAG && failure === action;

  finish(failsHere ? 1 : 0);
}

finish(1, `Unexpected command: ${command}\n`);
