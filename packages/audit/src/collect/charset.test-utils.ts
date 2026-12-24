const BYTE_VALUES = 256;

/**
 * Text as bytes in a single-byte encoding, which `TextEncoder` cannot write.
 * The table is the platform decoder's own, read backwards.
 */
export function encodeSingleByte(text: string, label: string): Uint8Array<ArrayBuffer> {
  const decoder = new TextDecoder(label);
  const byteOf = new Map(
    Array.from({ length: BYTE_VALUES }, (_, byte) => [
      decoder.decode(new Uint8Array([byte])),
      byte,
    ]),
  );
  return Uint8Array.from(text, (character) => {
    const byte = byteOf.get(character);
    if (byte === undefined) throw new Error(`${label} cannot write ${character}`);
    return byte;
  });
}
