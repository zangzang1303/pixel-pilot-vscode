const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vscode = require('vscode');

async function run() {
  const extension = vscode.extensions.getExtension('pixel-pilot-team.pixel-pilot-vscode');
  assert.ok(extension, 'Pixel Pilot extension must be discoverable in the Extension Development Host.');

  await extension.activate();
  assert.equal(extension.isActive, true, 'Pixel Pilot extension must activate successfully.');

  const registered = new Set(await vscode.commands.getCommands(true));
  for (const command of [
    'pixel-pilot.openStudio',
    'pixelPilot.openSidebar',
    'pixel-pilot.upscaleImage',
    'pixelPilot.removeBackground',
    'pixelPilot.clearApiKey',
    'pixelPilot.diagnoseSetup'
  ]) {
    assert.ok(registered.has(command), `Expected command to be registered: ${command}`);
  }

  // Opening the Studio exercises the contributed command and webview host
  // without calling an external model provider.
  await vscode.commands.executeCommand('pixel-pilot.openStudio');
  const deadline = Date.now() + 5000;
  let studioTab;
  while (Date.now() < deadline && !studioTab) {
    studioTab = vscode.window.tabGroups.all
      .flatMap(group => group.tabs)
      .find(tab => tab.label === 'Pixel Pilot - AI Studio');
    if (!studioTab) await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(studioTab, 'Opening Studio must create the expected visible webview tab.');

  // These context commands must be safe when no editor/image URI is supplied.
  // This covers the empty/no-workspace recovery path in a real Extension Host
  // without triggering a cloud call or writing an artifact.
  await vscode.commands.executeCommand('pixelPilot.openSidebar');
  await vscode.commands.executeCommand('pixelPilot.removeBackground');
  await vscode.commands.executeCommand('pixelPilot.vectorizeImage');
  await vscode.commands.executeCommand('pixel-pilot.upscaleImage');

  // A task ID runs only that diagnostic and returns the same report shown to users.
  // Sharp is local and needs no provider or credential in this isolated profile.
  const setupReport = await vscode.commands.executeCommand('pixelPilot.diagnoseSetup', 'sharp');
  assert.match(setupReport, /\[PASS\] Sharp/);

  // Exercise a public image command in the real Extension Host. The fixture
  // and output live in the runner-owned workspace, never in the user's files.
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri;
  assert.ok(workspace, 'E2E must open an isolated workspace.');
  const sharp = require(path.join(extension.extensionPath, 'node_modules', 'sharp'));
  const fixtureName = `e2e-source-${Date.now()}`;
  const inputUri = vscode.Uri.joinPath(workspace, `${fixtureName}.png`);
  const outputUri = vscode.Uri.joinPath(workspace, 'assets', `${fixtureName}_upscaled.png`);
  const input = await sharp({ create: {
    width: 3, height: 2, channels: 4,
    background: { r: 25, g: 75, b: 125, alpha: 1 }
  } }).png().toBuffer();
  await vscode.workspace.fs.writeFile(inputUri, input);
  try {
    // The public Studio command must hand an image to the Host, create a
    // session, and persist its DAG in this runner-owned VS Code profile.
    await vscode.commands.executeCommand('pixel-pilot.openStudio', inputUri);
    const storePath = path.resolve(workspace.fsPath, '..', 'user-data', 'User',
      'globalStorage', extension.id, '.pixelpilot_sessions.json');
    let storedSession;
    let migratedStore;
    const sessionDeadline = Date.now() + 5000;
    while (Date.now() < sessionDeadline) {
      if (fs.existsSync(storePath)) {
        const store = JSON.parse(fs.readFileSync(storePath, 'utf8'));
        storedSession = store.sessions?.find(session => session.title === `${fixtureName}.png`);
        if (storedSession) {
          assert.equal(store.schemaVersion, 2);
          migratedStore = store;
          break;
        }
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(storedSession, 'Opening an image in Studio must persist its session.');
    assert.ok(migratedStore.sessions.some(session => session.sessionId === 'e2e-legacy-session'),
      'The v1 session must survive migration and a new image session.');
    const backups = fs.readdirSync(path.dirname(storePath)).filter(name =>
      name.startsWith('.pixelpilot_sessions.json.v1.bak.'));
    assert.ok(backups.length > 0, 'Migrating the v1 store must create a backup.');
    const backup = JSON.parse(fs.readFileSync(path.join(path.dirname(storePath), backups.at(-1)), 'utf8'));
    assert.equal(backup[0]?.sessionId, 'e2e-legacy-session');
    assert.ok(storedSession.nodes[storedSession.rootNodeId].outputImageUri,
      'The persisted root must reference the loaded image artifact.');
    const { SessionManager } = require(path.join(extension.extensionPath, 'out', 'services', 'session', 'SessionManager'));
    const reopened = new SessionManager(path.dirname(storePath)).getSession(storedSession.sessionId);
    assert.equal(reopened?.title, `${fixtureName}.png`, 'A new SessionManager must reopen the Host-written session.');

    await vscode.commands.executeCommand('pixel-pilot.upscaleImage', inputUri);
    const output = await vscode.workspace.fs.readFile(outputUri);
    const metadata = await sharp(Buffer.from(output)).metadata();
    assert.equal(metadata.format, 'png');
    assert.equal(metadata.width, 6);
    assert.equal(metadata.height, 4);
  } finally {
    await vscode.workspace.fs.delete(inputUri, { useTrash: false });
    try { await vscode.workspace.fs.delete(outputUri, { useTrash: false }); }
    catch (error) { if (error.code !== 'FileNotFound') throw error; }
  }
}

module.exports = { run };
