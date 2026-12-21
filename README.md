# audioreactive

An open source, audio-reactive visual tool for graphic designers.
Drop in an image and a piece of music, stack visual effects as layers, and export a video or a sequence of frames. No node graphs and no code.

Audio-reactive visuals are usually built in node-based environments aimed at programmers and VJs. Graphic designers think in layers, type and composition, so this tool is organised the way they already work.

This project is the final degree project (TFG) of Hugo Rodríguez Ortega, 4th-year Graphic Design, UDIT (Madrid), course 2026-27. It is developed in the open and licensed under GPL-3.0.

## What it does

- Layers of effects driven by the audio (spectrum, beats, stems), with keyframes and LFOs.
- Import of SVG, PSD and AI files as layers, plus text and vector shapes.
- Live audio input and recording, and export to video or PNG sequence.
- Runs in the browser (React, TypeScript, Vite, PixiJS).

## Research behind it

The thesis has two research strands, published openly alongside the software:

1. The historical relationship between graphic design and music in Europe and Spain, 1910 to today.
2. The history and theory of the interfaces of creative tools.

## Run it

Requires Node 22 or newer and pnpm.

```
pnpm install
pnpm dev
pnpm check   # type-check, lint and unit tests
```

## Use of AI

AI use is declared and logged, as the university requires. Claude Code is used as a development collaborator. See [docs/USO-IA.md](docs/USO-IA.md). Design decisions and research direction are the author's.

## License

GPL-3.0. See [LICENSE](LICENSE).
