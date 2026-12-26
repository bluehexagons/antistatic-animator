export const objectNames = (text: string): string[] =>
  [...text.matchAll(/^[\t ]*[og][\t ]+(\S+)/gm)].map(([, name]) => name);
