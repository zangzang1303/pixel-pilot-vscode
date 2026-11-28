const assert = require('node:assert/strict');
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
