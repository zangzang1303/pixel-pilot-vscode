import sharp from 'sharp';

export type IconPlatform = 'web' | 'android' | 'ios' | 'all';
export const ICON_PLATFORMS: readonly IconPlatform[] = ['web', 'android', 'ios', 'all'];

export interface IconFile {
  /** Path inside the bundle folder, using forward slashes. */
  path: string;
  buffer: Buffer;
}

export interface IconSet {
  files: IconFile[];
  /** Markup to paste into <head> for the web set. */
  htmlSnippet?: string;
}

async function squarePng(input: Buffer, size: number, background?: string): Promise<Buffer> {
  const pipeline = sharp(input).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } });
  // iOS rejects icons with transparency, so they are flattened onto a solid colour.
  return (background ? pipeline.flatten({ background }) : pipeline).png().toBuffer();
}

/** Minimal ICO container holding PNG-compressed entries (supported by every current browser). */
export function encodeIco(pngs: Array<{ size: number; buffer: Buffer }>): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const directory = Buffer.alloc(16 * pngs.length);
  let offset = header.length + directory.length;
  pngs.forEach((png, index) => {
    const base = index * 16;
    directory.writeUInt8(png.size >= 256 ? 0 : png.size, base);
    directory.writeUInt8(png.size >= 256 ? 0 : png.size, base + 1);
    directory.writeUInt8(0, base + 2);
    directory.writeUInt8(0, base + 3);
    directory.writeUInt16LE(1, base + 4);
    directory.writeUInt16LE(32, base + 6);
    directory.writeUInt32LE(png.buffer.length, base + 8);
    directory.writeUInt32LE(offset, base + 12);
    offset += png.buffer.length;
  });
  return Buffer.concat([header, directory, ...pngs.map(png => png.buffer)]);
}

async function webSet(input: Buffer, appName: string): Promise<IconSet> {
  const sizes = [16, 32, 48];
  const small = await Promise.all(sizes.map(async size => ({ size, buffer: await squarePng(input, size) })));
  const files: IconFile[] = [
    { path: 'web/favicon.ico', buffer: encodeIco(small) },
    { path: 'web/favicon-16x16.png', buffer: small[0].buffer },
    { path: 'web/favicon-32x32.png', buffer: small[1].buffer },
    { path: 'web/apple-touch-icon.png', buffer: await squarePng(input, 180, '#ffffff') },
    { path: 'web/android-chrome-192x192.png', buffer: await squarePng(input, 192) },
    { path: 'web/android-chrome-512x512.png', buffer: await squarePng(input, 512) }
  ];
  const manifest = {
    name: appName, short_name: appName,
    icons: [
      { src: 'android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
      { src: 'android-chrome-512x512.png', sizes: '512x512', type: 'image/png' }
    ],
    theme_color: '#ffffff', background_color: '#ffffff', display: 'standalone'
  };
  files.push({ path: 'web/site.webmanifest', buffer: Buffer.from(JSON.stringify(manifest, null, 2) + '\n') });
  const htmlSnippet = [
    '<link rel="icon" href="/favicon.ico" sizes="any">',
    '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">',
    '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">',
    '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">',
    '<link rel="manifest" href="/site.webmanifest">'
  ].join('\n');
  files.push({ path: 'web/head-snippet.html', buffer: Buffer.from(htmlSnippet + '\n') });
  return { files, htmlSnippet };
}

async function androidSet(input: Buffer): Promise<IconSet> {
  const densities: Array<[string, number]> = [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]];
  const files: IconFile[] = [];
  for (const [density, size] of densities) {
    files.push({ path: `android/mipmap-${density}/ic_launcher.png`, buffer: await squarePng(input, size) });
  }
  files.push({ path: 'android/playstore-icon-512.png', buffer: await squarePng(input, 512) });
  return { files };
}

async function iosSet(input: Buffer): Promise<IconSet> {
  // Xcode 14+ accepts a single 1024 universal icon; common legacy sizes are kept for older targets.
  const entries: Array<{ size: number; idiom: string; scale: string; points: string }> = [
    { size: 1024, idiom: 'universal', scale: '1x', points: '1024x1024' },
    { size: 180, idiom: 'iphone', scale: '3x', points: '60x60' },
    { size: 120, idiom: 'iphone', scale: '2x', points: '60x60' },
    { size: 167, idiom: 'ipad', scale: '2x', points: '83.5x83.5' },
    { size: 152, idiom: 'ipad', scale: '2x', points: '76x76' }
  ];
  const files: IconFile[] = [];
  const images = [];
  for (const entry of entries) {
    const filename = `icon-${entry.size}.png`;
    files.push({ path: `ios/AppIcon.appiconset/${filename}`, buffer: await squarePng(input, entry.size, '#ffffff') });
    images.push(entry.idiom === 'universal'
      ? { filename, idiom: 'universal', platform: 'ios', size: entry.points }
      : { filename, idiom: entry.idiom, scale: entry.scale, size: entry.points });
  }
  files.push({ path: 'ios/AppIcon.appiconset/Contents.json',
    buffer: Buffer.from(JSON.stringify({ images, info: { author: 'pixel-pilot', version: 1 } }, null, 2) + '\n') });
  return { files };
}

/** Build the icon files for one platform (or all) from a source image. */
export async function buildIconSet(input: Buffer, platform: IconPlatform, appName = 'App'): Promise<IconSet> {
  if (!ICON_PLATFORMS.includes(platform)) throw new Error(`Unsupported icon platform: ${platform}`);
  const sets: IconSet[] = [];
  if (platform === 'web' || platform === 'all') sets.push(await webSet(input, appName));
  if (platform === 'android' || platform === 'all') sets.push(await androidSet(input));
  if (platform === 'ios' || platform === 'all') sets.push(await iosSet(input));
  return { files: sets.flatMap(set => set.files), htmlSnippet: sets.find(set => set.htmlSnippet)?.htmlSnippet };
}
