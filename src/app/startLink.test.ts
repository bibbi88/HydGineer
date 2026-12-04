// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  circuitLink,
  decodeCircuit,
  encodeCircuit,
  fetchStartCircuit,
  parseStartLink,
} from './startLink';
import { EXAMPLES } from '../persistence/examples';

describe('parseStartLink', () => {
  it('reads nothing from a plain address', () => {
    expect(parseStartLink('', '')).toEqual({
      circuit: null,
      present: false,
      run: false,
      cutaway: false,
    });
  });

  it('reads an example (1-based), present and run from the query', () => {
    expect(parseStartLink('?example=2&present&run=1', '')).toEqual({
      circuit: { kind: 'example', index: 1 },
      present: true,
      run: true,
      cutaway: false,
    });
  });

  it('reads the fragment too, and lets it win', () => {
    const link = parseStartLink('?present=0', '#present&circuit=abc');
    expect(link.present).toBe(true);
    expect(link.circuit).toEqual({ kind: 'circuit', data: 'abc' });
  });

  it('takes a file URL', () => {
    const link = parseStartLink('?file=https%3A%2F%2Fexample.org%2Fa.hgcl', '');
    expect(link.circuit).toEqual({ kind: 'file', url: 'https://example.org/a.hgcl' });
  });

  it('ignores an example that is not a number, and run=off', () => {
    expect(parseStartLink('?example=abc&run=off', '')).toEqual({
      circuit: null,
      present: false,
      run: false,
      cutaway: false,
    });
  });

  it('reads the cutaway view, bare or as view=cutaway', () => {
    expect(parseStartLink('?cutaway', '').cutaway).toBe(true);
    expect(parseStartLink('', '#view=cutaway').cutaway).toBe(true);
    expect(parseStartLink('?cutaway=0', '').cutaway).toBe(false);
  });
});

describe('circuits carried in a link', () => {
  it('round-trips every example', async () => {
    for (const ex of EXAMPLES) {
      const file = ex.file();
      const data = await encodeCircuit(file);
      expect(data).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(await decodeCircuit(data)).toEqual(file);
    }
  });

  it('makes a link that reads back as the same circuit', async () => {
    const file = EXAMPLES[0]!.file();
    const url = await circuitLink(file, { present: true }, 'https://x.org/app/?example=1#old');
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe('https://x.org/app/');
    expect(u.search).toBe('');
    const link = parseStartLink(u.search, u.hash);
    expect(link.present).toBe(true);
    expect(await fetchStartCircuit(link.circuit!)).toEqual(file);
  });

  it('carries the cutaway view in the link', async () => {
    const url = await circuitLink(
      EXAMPLES[0]!.file(),
      { present: true, cutaway: true },
      'https://x.org/',
    );
    const u = new URL(url);
    const link = parseStartLink(u.search, u.hash);
    expect(link.cutaway).toBe(true);
    expect(link.present).toBe(true);
  });

  it('points a link made in the desktop app at the public app', async () => {
    const url = await circuitLink(EXAMPLES[0]!.file(), {}, 'file:///opt/app/index.html');
    expect(url.startsWith('https://bibbi88.github.io/HydGineer/#circuit=')).toBe(true);
  });

  it('says which example is missing', async () => {
    await expect(fetchStartCircuit({ kind: 'example', index: 99 })).rejects.toThrow(
      'there is no example 100',
    );
  });
});
