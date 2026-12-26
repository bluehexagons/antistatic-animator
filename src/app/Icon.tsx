/** A single stroke weight for the editor's small controls on every platform. */
const paths = {
  grid: 'M3 3h18v18H3z M3 9h18M3 15h18M9 3v18M15 3v18',
  ground: 'M2 15h20M6 15l-3 4m8-4-3 4m8-4-3 4m8-4-3 4M12 3v8m-3-3 3 3 3-3',
  hit: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  onion: 'M15 12a6.5 8 0 1 1-13 0 6.5 8 0 1 1 13 0M22 12a6.5 8 0 1 1-13 0 6.5 8 0 1 1 13 0',
  tag: 'M3 3h9l10 10-9 9L3 12z M9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  shield: 'M12 2 3.5 5v6c0 5 4.5 9 8.5 11 4-2 8.5-6 8.5-11V5z',
  fit: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  undo: 'M9 5l-6 6 6 6M3 11h11q7 0 7 8',
  redo: 'M15 5l6 6-6 6m6-6H10q-7 0-7 8',
  folder: 'M2 5h7l2 3h11v12H2zM2 11h20',
  project: 'M3 4h18v13H3zM8 21h8m-4-4v4',
  import: 'M12 2v13m-5-5 5 5 5-5M3 15v6h18v-6',
  files: 'M6 17H3V2h11v3M8 7h9l4 4v11H8zM16 7v5h5',
  examples: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  copy: 'M8 8h13v13H8zM4 16H3V3h13v1',
  paste: 'M8 5H4v16h16V5h-4M8 3h8v4H8zM8 12h8M8 16h5',
  mirror: 'M12 2v20M8 6 2 18h6zM16 6l6 12h-6z',
  add: 'M4 12h16M12 4v16',
};
export function Icon({ name, size = 16 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
