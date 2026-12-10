# Silicon Studio site

The landing page for Silicon Studio: Next.js 16, React 19, Tailwind CSS 4, GSAP and Lenis, built on the
Nexsas `ai-saas-software` template (its tokens, type scale, reveal animation, badge and buttons).

```sh
npm install
npm run dev      # http://localhost:3000
npm run build
```

- `src/app/page.tsx`: the page, one section per component in `src/components/silicon/`.
- `public/images/silicon/`: real screenshots of Silicon Studio, the app icon and the Flip mascot.
- Numbers on the page come from `silicon-studio/SILICON_STUDIO.md` (measured on an M2 Max).

## TODO

- When `silicon-flip` ships (see `silicon-studio/extensions/silicon-studio/flip-model/README.md`), replace
  the "still in training" note in `flip.tsx` with its measured results against qwen3:4b-instruct.
- Add a download link once there is a published DMG.
