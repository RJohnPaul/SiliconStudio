"""Refresh the offline reproduction package from the repository root."""
from pathlib import Path
from subprocess import check_output
from zipfile import ZipFile, ZIP_DEFLATED

source = 'silicon-studio/extensions/silicon-studio/src/timing.ts'
with ZipFile('site/public/research/benchmark.zip', 'w', ZIP_DEFLATED) as archive:
    for filename in ('README.md', 'histogram.rs', 'compare.mjs'):
        archive.write(Path('research') / filename)
    archive.write(source, 'research/revised.ts')
    archive.writestr('research/original.ts', check_output([
        'git', 'show', 'b6989e5fd0a3cfebf56872c35812579b1d88d673:' + source]))
    archive.write('site/public/research/pwm.json', 'research/pwm.json')
    root = Path(source).parents[1]
    archive.write(root/'out/timing.js', 'research/out/timing.cjs')
    archive.write(root/'resources/timing.wasm', 'research/resources/timing.wasm')
    archive.write(root/'rust/timing.rs', 'research/rust/timing.rs')
