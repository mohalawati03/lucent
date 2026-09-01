# General Sans

The founder's Figma face, and the workspace's Latin type.

- Source: https://www.fontshare.com/fonts/general-sans
- Licence: ITF Free Font License (free for personal and commercial use)
- Weights shipped: 400 Regular, 500 Medium, 600 Semibold — the three the
  design uses. A fourth would be download weight nobody reads.
- Coverage: Latin only. There is **no Arabic** in this family; Arabic is
  IBM Plex Sans Arabic's job, and `globals.css` puts Plex first under `rtl`.

Wired in `src/app/layout.tsx` with `next/font/local` onto `--font-latin`.
To update, re-download the woff2 files from Fontshare under the same names.
