// AI provenance: an XMP note inside exported PNG files, using the IPTC "digital source type" vocabulary that
// Google, Adobe and others read. It is a plain note, not a signature: re-saving or a screenshot removes it.
const TYPES = {
  generated: 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia',
  edited: 'http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia'
};

export function provenanceXmp(kind) {
  return `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" Iptc4xmpExt:DigitalSourceType="${TYPES[kind]}" xmp:CreatorTool="Pixel Pilot"/></rdf:RDF></x:xmpmeta>`;
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Insert the note right after IHDR. Anything that is not a PNG data URI is returned unchanged. */
export function markPng(dataUri, kind) {
  const prefix = 'data:image/png;base64,';
  if (!TYPES[kind] || !String(dataUri).startsWith(prefix)) return dataUri;
  const png = atob(dataUri.slice(prefix.length));
  if (png.slice(12, 16) !== 'IHDR' || png.slice(0, 4096).includes('digitalsourcetype')) return dataUri;
  const body = `iTXtXML:com.adobe.xmp\0\0\0\0\0${provenanceXmp(kind)}`;
  const u32 = value => String.fromCharCode((value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255);
  const chunk = u32(body.length - 4) + body + u32(crc32(Uint8Array.from(body, char => char.charCodeAt(0))));
  return prefix + btoa(png.slice(0, 33) + chunk + png.slice(33));
}

/** 'generated' | 'edited' | '' for an uploaded file (any format: the note is plain text near the start or end). */
export function readProvenance(dataUri) {
  const match = /^data:image\/[a-z+]+;base64,(.*)$/s.exec(String(dataUri));
  if (!match) return '';
  const bytes = atob(match[1]);
  if (bytes.includes('compositeWithTrainedAlgorithmicMedia')) return 'edited';
  return bytes.includes('trainedAlgorithmicMedia') ? 'generated' : '';
}
