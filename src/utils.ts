/**
 * Small shared utilities. Storage and watching has moved to `./storage/`.
 */

export const objHas = (o: object, prop: string | number | symbol) =>
  Object.prototype.hasOwnProperty.call(o, prop);

/** File extension pattern for JSONC character/animation data files. */
export const DATA_FILE_RE = /\.jsonc?$/i;

/** Case and JSONC extension variants compete for the same game file. */
export const dataFileKey = (file: string) => file.replace(DATA_FILE_RE, '').toLowerCase();

/** Bone names a hitbubble `follow` can target, with `2` for a bone's other end. */
export const followCandidates = (character: { hurtbubbles: { name?: string }[] }): Set<string> => {
  const out = new Set<string>();
  for (const b of character.hurtbubbles) {
    if (b?.name) {
      out.add(b.name);
      out.add(`${b.name}2`);
    }
  }
  return out;
};
