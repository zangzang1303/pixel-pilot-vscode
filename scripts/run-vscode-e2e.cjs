const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { downloadAndUnzipVSCode } = require('@vscode/test-electron');

const root = path.resolve(__dirname, '..');
const extensionRoot = process.env.PIXEL_PILOT_E2E_EXTENSION_ROOT
  ? path.resolve(process.env.PIXEL_PILOT_E2E_EXTENSION_ROOT)
  : root;
const extensionManifest = path.join(extensionRoot, 'package.json');
if (!fs.existsSync(extensionManifest) || JSON.parse(fs.readFileSync(extensionManifest, 'utf8')).name !== 'pixel-pilot-vscode') {
  throw new Error('E2E extension root must contain the Pixel Pilot package manifest.');
}
const candidates = [
  process.env.VSCODE_EXECUTABLE_PATH,
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
  'C:\\Program Files\\Microsoft VS Code\\Code.exe'
].filter(Boolean);
// A desktop install with a staged update hands launches to the user's running VS Code (stray
// Welcome windows, no isolated instance), so skip it; see run-ui-e2e.cjs.
const hasPendingUpdate = candidate => ['new_Code.exe', 'updating_version']
  .some(name => fs.existsSync(path.join(path.dirname(candidate), name)));
const vscodeExecutablePath = candidates.find(candidate => {
  if (!fs.existsSync(candidate)) return false;
  if (candidate !== process.env.VSCODE_EXECUTABLE_PATH && hasPendingUpdate(candidate)) {
    console.log(`Skipping ${candidate}: a VS Code update is pending; restart VS Code to use it.`);
    return false;
  }
  const probeEnvironment = { ...process.env };
  delete probeEnvironment.ELECTRON_RUN_AS_NODE;
  const probe = spawnSync(candidate, ['--version', `--user-data-dir=${path.join(root, '.vscode-test', 'probe-data')}`], {
    encoding: 'utf8', env: probeEnvironment, timeout: 20_000, windowsHide: true
  });
  // The local "Code.exe" can be a Node-based CLI shim. The test runner needs
  // the Electron desktop executable, whose version is numeric (for example
  // 1.85.2), not a Node version such as v24.x.
  return probe.status === 0 && !/^v\d+\./.test((probe.stdout || '').trim());
});

async function main() {
  // Download the minimum VS Code version advertised by package.json into the
  // runner-owned .vscode-test directory; never reuse the user's profile.
  const executable = vscodeExecutablePath || await downloadAndUnzipVSCode({ version: '1.85.2' });
  const profileRoot = path.join(root, '.vscode-test', 'e2e-profile');
  const workspaceRoot = path.join(profileRoot, 'workspace');
  fs.mkdirSync(workspaceRoot, { recursive: true });
  // Seed only the runner-owned profile with a v1 store. Opening a real image
  // below must migrate it through the extension's normal session write path.
  const storeRoot = path.join(profileRoot, 'user-data', 'User', 'globalStorage', 'pixel-pilot-team.pixel-pilot-vscode');
  fs.mkdirSync(storeRoot, { recursive: true });
  const legacyStore = [{
    sessionId: 'e2e-legacy-session', title: 'Legacy session', createdAt: 1, updatedAt: 1,
    rootNodeId: 'node_0_root', currentNodeId: 'node_0_root', messages: [],
    nodes: { node_0_root: {
      nodeId: 'node_0_root', parentId: null, childrenIds: [], timestamp: 1,
      operation: 'original', operationLabel: 'Original', inputImageUri: '', outputImageUri: '',
      metrics: { model: 'Input Source', latencyMs: 0, costUsd: 0 }
    } }
  }];
  fs.writeFileSync(path.join(storeRoot, '.pixelpilot_sessions.json'), JSON.stringify(legacyStore, null, 2));
  const args = [
    `--extensionTestsPath=${path.join(root, 'test', 'e2e', 'extensionHost.cjs')}`,
    `--extensionDevelopmentPath=${extensionRoot}`,
    `--user-data-dir=${path.join(profileRoot, 'user-data')}`,
    `--extensions-dir=${path.join(profileRoot, 'extensions')}`,
    '--disable-updates',
    '--skip-welcome',
    '--skip-release-notes',
    '--disable-workspace-trust',
    workspaceRoot
  ];
  // Some restricted Windows runners deny Electron's cache/network sandbox
  // setup before the Extension Host starts. This opt-in diagnostic mode is
  // only for an isolated E2E profile and must not be counted as clean-machine
  // sandbox acceptance.
  if (process.env.PIXEL_PILOT_E2E_DISABLE_ELECTRON_SANDBOX === '1') {
    args.push('--no-sandbox', '--disable-gpu', '--disable-gpu-sandbox');
  }

  const exitCode = await new Promise((resolve, reject) => {
    const environment = { ...process.env };
    // Codex/Extension Host invocations set this flag so Code.exe behaves as
    // Node. The E2E child must be the Electron desktop application instead.
    delete environment.ELECTRON_RUN_AS_NODE;
    const child = spawn(executable, args, {
      stdio: 'inherit',
      windowsHide: true,
      shell: false,
      env: environment
    });
    child.once('error', reject);
    child.once('exit', code => resolve(code ?? 1));
  });
  if (exitCode !== 0) {
    throw new Error(`Extension Development Host E2E failed with exit code ${exitCode}.`);
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
