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

## Installer downloads

The landing page links directly to the GitHub latest release. Upload Silicon-Studio-Setup-x64.exe and Silicon-Studio-arm64.dmg with matching .sha256 files for every release. Use the stable names inside the checksum files. Publish and verify these assets before promoting the site. The /download routes still support older versioned links.

The Rust logo comes from [Simple Icons](https://github.com/simple-icons/simple-icons/blob/develop/icons/rust.svg). Rust and its logo are trademarks of the Rust Foundation.

The six images in `public/images/silicon/pwm` come from the Windows tool environment tested under x64 emulation. For each platform, rerun the shipped PWM example, then copy `place.png`, `cts.png` and `route.png` from the physical run’s image directory. Refresh `routed-pwm.tsx` with the corresponding route and finish metrics.

## Documentation and labs

Open `/docs` for the interactive die floorplan, `/docs/metal-stack` for the routing layers and
`/docs/clock-tree` for clock distribution. Each model is an illustrative diagram with selectable
parts and a practice question. The homepage uses the same Three.js scenes. They load as they
approach the viewport and render on interaction. Drag the canvas or focus it and use the arrow
keys to rotate. With WebGL disabled, the part descriptions and exercises remain available.

The Johnson counter lab lives at `/docs/counter` and timing report comparison at `/docs/compare`.
Older shared counter URLs that include setup parameters redirect to the lab.
Add guide sections in `src/components/docs/guides.ts` or `src/components/docs/lessons.ts`. MiniSearch indexes their titles, text
and code in the browser. Use Cmd/Ctrl+K to focus search and arrow keys to select a result.

The counter preview calculates ideal transitions in TypeScript. The ZIP includes the matching
Verilog, a self-checking testbench, SDC constraints and silicon.json. To check all 32 configurations
with Node 24, Icarus Verilog and vvp on PATH, run `node test/counter.mjs` from this directory.

The timing comparison reads the metrics and clocks in Silicon Studio timing_paths.json files
locally. It displays reported fmax without estimating missing values. The sample is a 5 ns ring
counter run. Selecting a file clears the example pair. File contents are never put in shared URLs.

### Pathway

At `/docs/pathway`, follow an unsigned four-bit ADD through nine stops. The seven nested
maps use a common coordinate system. The scale indicates magnification within this teaching
diagram. It does not represent a measured layout or transistor timing. The last two steps
return to the adder and the core for carry propagation and clocked writeback.

Choose a numbered stop, tap the diagram, or use Play tour. When the map has focus, use the
left and right arrow keys to change steps, + and − to zoom, and 0 to recenter. On touch
screens pinch to zoom and drag the magnified view. The waveform button pauses signal motion.
Reduced motion skips camera travel and moving signals. Change R1 and R2 at any stop and
choose the bit to trace in the adder. Use the clock on the final step to write R3.

Pathway lives in `src/components/docs/pathway/`. The lesson text in `operation.ts` feeds
the local search index. Run `node test/pathway.mjs` with Node 24 to check every input pair.
