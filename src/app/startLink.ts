/**
 * Links that open HydGineer with a circuit already on the canvas - for a slide (PowerPoint's
 * Web Viewer add-in), a web page or a message to students.
 *
 * The options can sit in the query (`?example=2&present`) or the fragment (`#present&run`); the
 * fragment never reaches the server, so a circuit carried in the link itself goes there.
 *
 *   example=N     the Nth built-in example (1 = the first in the Examples menu)
 *   file=URL      a .hgcl project file fetched from URL (the server must allow it: GitHub Pages
 *                 and raw.githubusercontent.com do)
 *   circuit=DATA  a whole circuit carried in the link (made by "Copy link to this circuit")
 *   present       presentation view: only the canvas and the simulation/view controls, and
 *                 nothing kept in (or read back from) this browser's open circuits
 *   run           starts the simulation as soon as the circuit is open
 *   cutaway       shows the parts in section (the cutaway view) - for this visit only, the
 *                 viewer's own setting is left as it is
 */

import type { ProjectFileV1 } from '../persistence/schema';
import { migrate } from '../persistence/migrations';
import { EXAMPLES } from '../persistence/examples';

/** Where a link made in the desktop app (a file:// page) points instead. */
export const PUBLIC_APP_URL = 'https://bibbi88.github.io/HydGineer/';

export type StartCircuit =
  | { kind: 'example'; index: number }
  | { kind: 'file'; url: string }
  | { kind: 'circuit'; data: string };

export interface StartLink {
  circuit: StartCircuit | null;
  present: boolean;
  run: boolean;
  cutaway: boolean;
}

/** A flag is on when given bare (`present`) or as anything but 0/false/no/off. */
function flag(params: URLSearchParams, name: string): boolean {
  if (!params.has(name)) return false;
  return !/^(0|false|no|off)$/i.test(params.get(name) ?? '');
}

/** Reads the options from a page address's query and fragment (the fragment wins). */
export function parseStartLink(search: string, hash: string): StartLink {
  const params = new URLSearchParams(search.replace(/^\?/, ''));
  for (const [k, v] of new URLSearchParams(hash.replace(/^#/, ''))) params.set(k, v);

  let circuit: StartCircuit | null = null;
  const data = params.get('circuit');
  const file = params.get('file');
  const example = params.get('example');
  if (data) circuit = { kind: 'circuit', data };
  else if (file) circuit = { kind: 'file', url: file };
  else if (example && /^\d+$/.test(example.trim())) {
    circuit = { kind: 'example', index: Number(example) - 1 };
  }
  return {
    circuit,
    present: flag(params, 'present'),
    run: flag(params, 'run'),
    // `cutaway`, or `view=cutaway`.
    cutaway: flag(params, 'cutaway') || params.get('view') === 'cutaway',
  };
}

// ---- A circuit carried in the link: JSON, deflated, base64url ----

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function pipe(bytes: Uint8Array, stream: GenericTransformStream): Promise<Uint8Array> {
  const out = new Response(bytes as BodyInit).body!.pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function encodeCircuit(file: ProjectFileV1): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(file));
  return toBase64Url(await pipe(json, new CompressionStream('deflate-raw')));
}

export async function decodeCircuit(data: string): Promise<ProjectFileV1> {
  const json = await pipe(fromBase64Url(data), new DecompressionStream('deflate-raw'));
  return migrate(JSON.parse(new TextDecoder().decode(json)));
}

/** The circuit a link asks for, ready to load. Throws with a readable reason if it can't be had. */
export async function fetchStartCircuit(c: StartCircuit): Promise<ProjectFileV1> {
  switch (c.kind) {
    case 'example': {
      const ex = EXAMPLES[c.index];
      if (!ex) throw new Error(`there is no example ${c.index + 1} (there are ${EXAMPLES.length})`);
      return ex.file();
    }
    case 'file': {
      const res = await fetch(c.url);
      if (!res.ok) throw new Error(`${c.url} answered ${res.status}`);
      return migrate(JSON.parse(await res.text()));
    }
    case 'circuit':
      return decodeCircuit(c.data);
  }
}

/** A link to `file` itself, on this page's address (or the public app, from the desktop app). */
export async function circuitLink(
  file: ProjectFileV1,
  opts: { present?: boolean; run?: boolean; cutaway?: boolean } = {},
  base: string = location.href,
): Promise<string> {
  const url = /^https?:/.test(base) ? new URL(base) : new URL(PUBLIC_APP_URL);
  url.search = '';
  const parts = [
    ...(opts.present ? ['present'] : []),
    ...(opts.run ? ['run'] : []),
    ...(opts.cutaway ? ['cutaway'] : []),
    `circuit=${await encodeCircuit(file)}`,
  ];
  url.hash = parts.join('&');
  return url.toString();
}
