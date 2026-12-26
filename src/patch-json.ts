import * as JSONC from 'jsonc-parser';

/** Preserve comments on untouched fields, including inside an edited object. */
export const patchJson = (
  originalText: string,
  original: unknown,
  value: unknown,
  path: JSONC.JSONPath = []
) => {
  const formattingOptions = {
    tabSize: 2,
    insertSpaces: true,
    eol: originalText.includes('\r\n') ? '\r\n' : '\n',
  };
  let output = originalText;
  const update = (path: JSONC.JSONPath, before: unknown, after: unknown): void => {
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    if (Array.isArray(before) && Array.isArray(after) && before.length === after.length) {
      // Reordered/replaced stable-ID entries need a fresh array; retaining
      // their old positions would attach comments to different scene objects.
      const sameIds = before.every((item, index) => {
        const next = after[index];
        return !item?.id || !next?.id || item.id === next.id;
      });
      if (sameIds) {
        before.forEach((item, index) => update([...path, index], item, after[index]));
        return;
      }
    } else if (
      before &&
      after &&
      typeof before === 'object' &&
      typeof after === 'object' &&
      !Array.isArray(before) &&
      !Array.isArray(after)
    ) {
      const oldObject = before as Record<string, unknown>;
      const newObject = after as Record<string, unknown>;
      const keys = new Set([...Object.keys(oldObject), ...Object.keys(newObject)]);
      for (const key of keys) update([...path, key], oldObject[key], newObject[key]);
      return;
    }
    // Replacing a scalar needs no formatter. In particular, keep comments and
    // spacing on the neighboring fields and the same line.
    const edits = JSONC.modify(
      output,
      path,
      after,
      before !== undefined && after !== undefined && typeof after !== 'object'
        ? {}
        : { formattingOptions }
    );
    output = JSONC.applyEdits(output, edits);
  };
  update(path, original, value);
  return output;
};
