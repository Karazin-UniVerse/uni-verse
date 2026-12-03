const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { test } = require('node:test');

const workflowPath = path.resolve(__dirname, '../../.github/workflows/deploy.yml');
const deployScriptPath = path.resolve(__dirname, '../../deploy/deploy.sh');
const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const cli = path.join(__dirname, 'fixtures/deploy-cli.cjs');
const sha = 'a'.repeat(40);
const previousSha = 'b'.repeat(40);
const stubs = ['git', 'ssh', 'curl', 'docker']
  .map((command) => `${command}() { node "$DEPLOY_TEST_CLI" ${command} "$@"; }`)
  .join('\n');

function readStep(name) {
  const lines = fs.readFileSync(workflowPath, 'utf8').split(/\r?\n/);
  const start = lines.indexOf(`      - name: ${name}`);

  assert.notEqual(start, -1, `Missing workflow step: ${name}`);
  const run = lines.indexOf('        run: |', start);

  assert.notEqual(run, -1, `Missing run block: ${name}`);
  const script = [];

  for (const line of lines.slice(run + 1)) {
    if (line && !line.startsWith('          ')) break;

    script.push(line.slice(10));
  }

  return script.join('\n');
}

function withState(callback) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'universe-deploy-'));
  const statePath = path.join(directory, 'state.json');

  fs.writeFileSync(statePath, JSON.stringify({ calls: [] }));

  try {
    const result = callback(directory, statePath);

    return { ...result, calls: JSON.parse(fs.readFileSync(statePath, 'utf8')).calls };
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function runStep(name, overrides = {}) {
  return withState((directory, statePath) =>
    spawnSync(bash, ['-e', '-o', 'pipefail', '-c', `${stubs}\n${readStep(name)}`], {
      encoding: 'utf8',
      env: {
        ...process.env,
        VPS_HOST: '203.0.113.10',
        VPS_SSH_PORT: '2222',
        VPS_KNOWN_HOSTS: '[203.0.113.10]:2222 ssh-ed25519 AAAATEST',
        VPS_SSH_KEY: 'test-private-key',
        NEXT_PUBLIC_API_URL: 'https://backend.example',
        FRONTEND_URL: 'https://frontend.example',
        GOOGLE_CLIENT_ID: '',
        CORS_ALLOWED_ORIGINS: '',
        GITHUB_SHA: sha,
        GITHUB_ACTOR: 'ci-bot',
        GITHUB_REPOSITORY: 'Karazin-UniVerse/uni-verse',
        GHCR_TOKEN: 'ghcr-test-token',
        GITHUB_ENV: path.join(directory, 'github-env'),
        GITHUB_STEP_SUMMARY: path.join(directory, 'summary'),
        BACKEND_IMAGE: `ghcr.io/karazin-universe/uni-verse/backend:${sha}`,
        FRONTEND_IMAGE: `ghcr.io/karazin-universe/uni-verse/frontend:${sha}`,
        DEPLOY_TEST_CLI: cli,
        DEPLOY_TEST_STATE: statePath,
        ...overrides,
      },
    }),
  );
}

function runDeployScript({ input = '', argument = sha, previous = true, ...overrides } = {}) {
  let files = {};

  const result = withState((directory, statePath) => {
    const deployDir = path.join(directory, 'server');

    fs.mkdirSync(deployDir);

    if (previous) {
      fs.writeFileSync(path.join(deployDir, '.image-tag'), `${previousSha}\n`);

      for (const file of ['docker-compose.yml', 'Caddyfile', 'ci.env']) {
        fs.writeFileSync(path.join(deployDir, file), `previous ${file}\n`);
      }
    }

    const run = spawnSync(
      bash,
      [
        '-c',
        `${stubs}\nexport -f ${['git', 'ssh', 'curl', 'docker'].join(' ')}\nbash "$DEPLOY_SCRIPT" "$@"`,
        'deploy',
        argument,
      ],
      {
        encoding: 'utf8',
        input,
        env: {
          ...process.env,
          DEPLOY_SCRIPT: deployScriptPath,
          DEPLOY_DIR: deployDir,
          REPOSITORY_RAW_URL: 'https://raw.example/repo',
          DEPLOY_TEST_CLI: cli,
          DEPLOY_TEST_STATE: statePath,
          DEPLOY_TEST_FAILING_TAG: sha,
          ...overrides,
        },
      },
    );

    files = Object.fromEntries(
      fs
        .readdirSync(deployDir)
        .map((file) => [file, fs.readFileSync(path.join(deployDir, file), 'utf8')]),
    );

    return run;
  });

  return { ...result, files };
}

const deployInput = [
  'GHCR_USER=ci-bot',
  'GHCR_TOKEN=ghcr-test-token',
  'FRONTEND_URL=https://frontend.example',
  'NEXT_PUBLIC_API_URL=https://backend.example',
  'GOOGLE_CLIENT_ID=client-id',
  'CORS_ALLOWED_ORIGINS=',
  '',
].join('\n');

test('rejects a slash-terminated frontend origin before writing build configuration', () => {
  const result = runStep('Validate deployment configuration', {
    FRONTEND_URL: 'https://frontend.example/',
  });

  assert.equal(result.status, 1);
  assert.match(result.stdout, /FRONTEND_URL must not end with a slash/);
  assert.equal(result.calls.length, 0);
});

test('rejects explicit scheme-default ports in FRONTEND_URL', () => {
  for (const url of ['https://frontend.example:443', 'http://frontend.example:80']) {
    const result = runStep('Validate deployment configuration', { FRONTEND_URL: url });

    assert.equal(result.status, 1);
    assert.match(result.stdout, /FRONTEND_URL must not include explicit scheme-default ports/);
    assert.equal(result.calls.length, 0);
  }
});

test('accepts a frontend origin without a trailing slash and writes GHCR image names', () => {
  let githubEnv = '';
  const result = withState((directory, statePath) => {
    const envFile = path.join(directory, 'github-env');
    const run = spawnSync(
      bash,
      ['-e', '-o', 'pipefail', '-c', readStep('Validate deployment configuration')],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          VPS_HOST: '203.0.113.10',
          VPS_SSH_PORT: '2222',
          VPS_KNOWN_HOSTS: 'known',
          VPS_SSH_KEY: 'key',
          NEXT_PUBLIC_API_URL: 'https://backend.example',
          FRONTEND_URL: 'https://frontend.example',
          GITHUB_SHA: sha,
          GITHUB_REPOSITORY: 'Karazin-UniVerse/uni-verse',
          GITHUB_ENV: envFile,
          DEPLOY_TEST_STATE: statePath,
        },
      },
    );

    githubEnv = fs.readFileSync(envFile, 'utf8');

    return run;
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(
    githubEnv,
    new RegExp(`BACKEND_IMAGE=ghcr.io/karazin-universe/uni-verse/backend:${sha}`),
  );
  assert.match(
    githubEnv,
    new RegExp(`FRONTEND_IMAGE=ghcr.io/karazin-universe/uni-verse/frontend:${sha}`),
  );
});

test('fails when a required VPS setting is missing', () => {
  for (const variable of ['VPS_HOST', 'VPS_SSH_PORT', 'VPS_KNOWN_HOSTS', 'VPS_SSH_KEY']) {
    const result = runStep('Validate deployment configuration', { [variable]: '' });

    assert.equal(result.status, 1);
    assert.match(
      result.stdout,
      new RegExp(`Missing develop environment variable or secret: ${variable}`),
    );
  }
});

test('rejects multi-line values that could inject extra deploy input lines', () => {
  const result = runStep('Validate deployment configuration', {
    GOOGLE_CLIENT_ID: 'client\nGHCR_TOKEN=stolen',
  });

  assert.equal(result.status, 1);
  assert.match(result.stdout, /GOOGLE_CLIENT_ID must be a single line/);
});

test('rejects noncanonical, uppercase-host, path-bearing, slash-terminated, scheme-default-port and delimiter-bearing entries in CORS_ALLOWED_ORIGINS', () => {
  for (const origins of [
    'http://localhost:3000/',
    'http://localhost:3000, https://dev.example/',
    'https://PREVIEW.example',
    'https://preview.example/app',
    'https://preview.example?foo=1',
    'ftp://preview.example',
    'https://dev.example:443',
    'http://localhost:3000, http://dev.example:80',
    'http://localhost:3000|INJECTED=1',
  ]) {
    const result = runStep('Validate deployment configuration', {
      CORS_ALLOWED_ORIGINS: origins,
    });

    assert.equal(result.status, 1);
    assert.match(result.stdout, /CORS_ALLOWED_ORIGINS entry must be a canonical http\(s\) origin/);
    assert.equal(result.calls.length, 0);
  }
});

test('accepts valid comma-separated CORS_ALLOWED_ORIGINS', () => {
  const result = runStep('Validate deployment configuration', {
    CORS_ALLOWED_ORIGINS: 'http://localhost:3000, https://preview.example',
  });

  assert.equal(result.status, 0, result.stderr);
});

test('skips an obsolete commit without connecting to the VPS', () => {
  const result = runStep('Deploy to VPS and check availability', {
    DEPLOY_TEST_LATEST_SHA: 'c'.repeat(40),
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /skipping obsolete deployment/);
  assert.deepEqual(
    result.calls.map((call) => call.command),
    ['git'],
  );
});

test('deploys the commit over SSH with a pinned host key and probes both services', () => {
  const result = runStep('Deploy to VPS and check availability');

  assert.equal(result.status, 0, result.stderr);
  const ssh = result.calls.find((call) => call.command === 'ssh');

  assert.equal(ssh.args.at(-1), sha);
  assert.equal(ssh.args.at(-2), 'root@203.0.113.10');
  assert.ok(ssh.args.includes('StrictHostKeyChecking=yes'));
  assert.ok(ssh.args.includes('BatchMode=yes'));
  assert.deepEqual(ssh.args.slice(ssh.args.indexOf('-p'), ssh.args.indexOf('-p') + 2), [
    '-p',
    '2222',
  ]);
  assert.equal(
    ssh.stdin,
    [
      'GHCR_USER=ci-bot',
      'GHCR_TOKEN=ghcr-test-token',
      'FRONTEND_URL=https://frontend.example',
      'NEXT_PUBLIC_API_URL=https://backend.example',
      'GOOGLE_CLIENT_ID=',
      'CORS_ALLOWED_ORIGINS=',
      '',
    ].join('\n'),
  );
  assert.deepEqual(
    result.calls.filter((call) => call.command === 'curl').map((call) => call.args.at(-1)),
    ['https://backend.example/', 'https://frontend.example/'],
  );
});

test('fails without probing when the VPS deploy fails', () => {
  const result = runStep('Deploy to VPS and check availability', { DEPLOY_TEST_FAILURE: 'ssh' });

  assert.equal(result.status, 1);
  assert.equal(result.calls.filter((call) => call.command === 'curl').length, 0);
});

test('fails when the backend probe fails after deploying', () => {
  const result = runStep('Deploy to VPS and check availability', {
    DEPLOY_TEST_FAILURE: 'backend-probe',
  });

  assert.notEqual(result.status, 0);
});

test('deploy.sh rejects anything but a full commit SHA without touching Docker', () => {
  for (const argument of ['', 'main', `${sha}; rm -rf /`, sha.toUpperCase()]) {
    const result = runDeployScript({ argument, input: deployInput });

    assert.equal(result.status, 2);
    assert.match(result.stderr, /expected a 40-character commit SHA/);
    assert.equal(result.calls.length, 0);
  }
});

test('deploy.sh rejects unexpected input keys', () => {
  const result = runDeployScript({ input: `${deployInput}DATABASE_URL=postgres://evil\n` });

  assert.equal(result.status, 2);
  assert.match(result.stderr, /unexpected input key 'DATABASE_URL'/);
  assert.equal(result.calls.length, 0);
});

test('deploy.sh downloads the release files, writes ci.env without the token and records the live tag', () => {
  const result = runDeployScript({ input: deployInput });

  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    result.files['docker-compose.yml'],
    `downloaded https://raw.example/repo/${sha}/deploy/docker-compose.yml\n`,
  );
  assert.equal(
    result.files.Caddyfile,
    `downloaded https://raw.example/repo/${sha}/deploy/Caddyfile\n`,
  );
  assert.equal(
    result.files['ci.env'],
    'FRONTEND_URL=https://frontend.example\nNEXT_PUBLIC_API_URL=https://backend.example\nGOOGLE_CLIENT_ID=client-id\nCORS_ALLOWED_ORIGINS=\n',
  );
  assert.equal(result.files['.image-tag'], `${sha}\n`);

  const login = result.calls.find((call) => call.command === 'docker' && call.args[0] === 'login');

  assert.equal(login.stdin, 'ghcr-test-token');
  assert.ok(login.args.includes('ci-bot'));
  assert.ok(
    result.calls.some(
      (call) => call.command === 'docker' && call.args[1] === 'up' && call.imageTag === sha,
    ),
  );
  assert.ok(result.calls.some((call) => call.command === 'docker' && call.args[0] === 'logout'));
});

test('deploy.sh restores the previous release when the new containers do not become healthy', () => {
  const result = runDeployScript({ input: deployInput, DEPLOY_TEST_FAILURE: 'up' });

  assert.equal(result.status, 1);
  assert.match(result.stderr, new RegExp(`rolling back to '${previousSha}'`));
  assert.equal(result.files['docker-compose.yml'], 'previous docker-compose.yml\n');
  assert.equal(result.files.Caddyfile, 'previous Caddyfile\n');
  assert.equal(result.files['ci.env'], 'previous ci.env\n');
  assert.equal(result.files['.image-tag'], `${previousSha}\n`);
  assert.deepEqual(
    result.calls
      .filter((call) => call.command === 'docker' && call.args[1] === 'up')
      .map((call) => call.imageTag),
    [sha, previousSha],
  );
});

test('deploy.sh does not start the new release when pulling its images fails', () => {
  const result = runDeployScript({ input: deployInput, DEPLOY_TEST_FAILURE: 'pull' });

  assert.equal(result.status, 1);
  assert.deepEqual(
    result.calls
      .filter((call) => call.command === 'docker' && call.args[1] === 'up')
      .map((call) => call.imageTag),
    [previousSha],
  );
  assert.ok(result.calls.some((call) => call.command === 'docker' && call.args[0] === 'logout'));
});
