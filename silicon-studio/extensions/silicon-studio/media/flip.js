/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip, the on-device AI mascot. A packaged chip (QFN) whose die is its face.
 *  Named after the flip-flop: one bit of memory, always on the clock edge.
 *
 *  SiliconFlip.svg({ mood, size, title })  -> SVG markup string
 *  SiliconFlip.mount(element, { mood, size, title }) -> the <svg> element (replaces element's children)
 *  SiliconFlip.setMood(svgOrHost, mood)
 *  Moods: idle | thinking | talking | happy | worried | sleeping   (animations live in flip.css)
 *--------------------------------------------------------------------------------------------*/
(function () {
	'use strict';

	const MOODS = ['idle', 'thinking', 'talking', 'happy', 'worried', 'sleeping'];
	let counter = 0;

	/** Full-color mascot, 120 x 120 viewBox. Every id is suffixed so several mascots can share a page. */
	function svg(opts) {
		const o = opts || {};
		const mood = MOODS.includes(o.mood) ? o.mood : 'idle';
		const size = o.size || 96;
		const n = 'flip' + (++counter) + (o.idSuffix || '');
		const title = o.title === undefined ? 'Flip, the Silicon Studio assistant' : o.title;
		const label = title ? `role="img" aria-label="${String(title).replace(/"/g, '&quot;')}"` : 'aria-hidden="true"';
		return `<svg class="flip" data-mood="${mood}" width="${size}" height="${size}" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" ${label}>
<defs>
	<linearGradient id="${n}-body" x1="0" y1="0" x2="0.35" y2="1">
		<stop offset="0" stop-color="#2a4370"/><stop offset="0.55" stop-color="#162540"/><stop offset="1" stop-color="#0b1424"/>
	</linearGradient>
	<linearGradient id="${n}-rim" x1="0" y1="0" x2="1" y2="1">
		<stop offset="0" stop-color="#5b7fb8"/><stop offset="1" stop-color="#1d3157"/>
	</linearGradient>
	<linearGradient id="${n}-pin" x1="0" y1="0" x2="0" y2="1">
		<stop offset="0" stop-color="#ffe0a3"/><stop offset="0.5" stop-color="#f2b155"/><stop offset="1" stop-color="#c97a26"/>
	</linearGradient>
	<linearGradient id="${n}-pinh" x1="0" y1="0" x2="1" y2="0">
		<stop offset="0" stop-color="#c97a26"/><stop offset="0.5" stop-color="#f2b155"/><stop offset="1" stop-color="#ffe0a3"/>
	</linearGradient>
	<linearGradient id="${n}-ring" x1="0" y1="0" x2="1" y2="1">
		<stop offset="0" stop-color="#6ff3dd"/><stop offset="1" stop-color="#38bdf8"/>
	</linearGradient>
	<radialGradient id="${n}-screen" cx="0.45" cy="0.35" r="0.85">
		<stop offset="0" stop-color="#133650"/><stop offset="1" stop-color="#07111d"/>
	</radialGradient>
	<linearGradient id="${n}-scan" x1="0" y1="0" x2="0" y2="1">
		<stop offset="0" stop-color="#5eead4" stop-opacity="0"/><stop offset="0.5" stop-color="#5eead4" stop-opacity="0.35"/><stop offset="1" stop-color="#5eead4" stop-opacity="0"/>
	</linearGradient>
	<filter id="${n}-glow" x="-60%" y="-60%" width="220%" height="220%">
		<feGaussianBlur stdDeviation="1.8" result="b"/>
		<feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
	</filter>
	<filter id="${n}-soft" x="-30%" y="-30%" width="160%" height="160%">
		<feGaussianBlur stdDeviation="3.2"/>
	</filter>
	<clipPath id="${n}-die"><rect x="33" y="38" width="54" height="44" rx="11"/></clipPath>
</defs>
<ellipse class="flip-shadow" cx="60" cy="113" rx="27" ry="3.6" fill="#000" opacity="0.3"/>
<g class="flip-bob">
	<g class="flip-antenna">
		<path d="M60 26 C60 18 65 13.5 70.5 11" fill="none" stroke="#9fb3d1" stroke-width="2.2" stroke-linecap="round"/>
		<circle class="flip-led-halo" cx="72" cy="10" r="7" fill="#fbbf24" opacity="0.28" filter="url(#${n}-soft)"/>
		<circle class="flip-led" cx="72" cy="10" r="4.2" fill="#fbbf24"/>
		<circle cx="70.6" cy="8.6" r="1.3" fill="#fff" opacity="0.8"/>
	</g>
	<g class="flip-arm flip-arm-l" fill="url(#${n}-pinh)">
		<rect x="12" y="46" width="12" height="5.5" rx="2.75"/>
		<rect x="12" y="57" width="12" height="5.5" rx="2.75"/>
		<rect x="12" y="68" width="12" height="5.5" rx="2.75"/>
	</g>
	<g class="flip-arm flip-arm-r" fill="url(#${n}-pinh)">
		<rect x="96" y="46" width="12" height="5.5" rx="2.75"/>
		<rect x="96" y="57" width="12" height="5.5" rx="2.75"/>
		<rect x="96" y="68" width="12" height="5.5" rx="2.75"/>
	</g>
	<g class="flip-feet" fill="url(#${n}-pin)">
		<rect class="flip-foot-l" x="42" y="95" width="9" height="11" rx="3.2"/>
		<rect class="flip-foot-r" x="69" y="95" width="9" height="11" rx="3.2"/>
	</g>
	<rect x="22" y="25" width="76" height="73" rx="18" fill="url(#${n}-body)"/>
	<rect x="22.75" y="25.75" width="74.5" height="71.5" rx="17.25" fill="none" stroke="url(#${n}-rim)" stroke-width="1.5"/>
	<path d="M30 34 Q31 28 39 27.5 L80 27.5 Q70 31 52 31 Q36 31 30 34 Z" fill="#fff" opacity="0.09"/>
	<circle cx="30.5" cy="33.5" r="2.1" fill="#5eead4" opacity="0.55"/>
	<text x="60" y="92.5" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" font-size="6.4" letter-spacing="1.6" fill="#8aa1c4" opacity="0.45">FL1P</text>
	<g class="flip-face">
		<rect x="31.5" y="36.5" width="57" height="47" rx="12.5" fill="none" stroke="#5eead4" stroke-opacity="0.18" stroke-width="3" filter="url(#${n}-soft)"/>
		<rect x="33" y="38" width="54" height="44" rx="11" fill="url(#${n}-screen)"/>
		<g clip-path="url(#${n}-die)">
			<g stroke="#5eead4" stroke-opacity="0.07" stroke-width="1">
				<path d="M33 45.5 H87 M33 52.5 H87 M33 59.5 H87 M33 66.5 H87 M33 73.5 H87"/>
				<path d="M44 38 V82 M60 38 V82 M76 38 V82" stroke-dasharray="1.5 3"/>
			</g>
			<path d="M33 38 H57 L43 82 H33 Z" fill="#fff" opacity="0.035"/>
			<rect class="flip-scan" x="33" y="30" width="54" height="12" fill="url(#${n}-scan)"/>
		</g>
		<rect x="33" y="38" width="54" height="44" rx="11" fill="none" stroke="url(#${n}-ring)" stroke-width="2.2"/>
		<g class="flip-brows" stroke="#5eead4" stroke-width="2" stroke-linecap="round" fill="none">
			<path d="M44 49.5 L52.5 46.5"/><path d="M76 49.5 L67.5 46.5"/>
		</g>
		<g class="flip-eyes" filter="url(#${n}-glow)">
			<g class="flip-eye flip-eye-l"><rect x="45" y="50" width="8.5" height="13.5" rx="4.25" fill="#5eead4"/><circle cx="47.6" cy="53.2" r="1.5" fill="#fff" opacity="0.85"/></g>
			<g class="flip-eye flip-eye-r"><rect x="66.5" y="50" width="8.5" height="13.5" rx="4.25" fill="#5eead4"/><circle cx="69.1" cy="53.2" r="1.5" fill="#fff" opacity="0.85"/></g>
		</g>
		<g class="flip-eyes-happy" stroke="#5eead4" stroke-width="2.8" stroke-linecap="round" fill="none" filter="url(#${n}-glow)">
			<path d="M44.5 59 Q49.25 50.5 54 59"/><path d="M66 59 Q70.75 50.5 75.5 59"/>
		</g>
		<g class="flip-eyes-closed" stroke="#5eead4" stroke-width="2.6" stroke-linecap="round" fill="none" opacity="0.8">
			<path d="M44.5 57 Q49.25 61.5 54 57"/><path d="M66 57 Q70.75 61.5 75.5 57"/>
		</g>
		<ellipse cx="40.5" cy="70" rx="3.6" ry="2.2" fill="#f472b6" opacity="0.42"/>
		<ellipse cx="79.5" cy="70" rx="3.6" ry="2.2" fill="#f472b6" opacity="0.42"/>
		<path class="flip-mouth flip-mouth-smile" d="M54.5 69.5 Q60 75 65.5 69.5" fill="none" stroke="#5eead4" stroke-width="2.3" stroke-linecap="round"/>
		<ellipse class="flip-mouth flip-mouth-open" cx="60" cy="71.5" rx="4" ry="2.8" fill="#5eead4"/>
		<path class="flip-mouth flip-mouth-wobble" d="M54 72 Q57 69.5 60 72 Q63 74.5 66 72" fill="none" stroke="#5eead4" stroke-width="2.2" stroke-linecap="round"/>
	</g>
	<path class="flip-sweat" d="M95 27 Q99 33.5 99 36.2 A4 4 0 0 1 91 36.2 Q91 33.5 95 27 Z" fill="#7dd3fc" opacity="0.9"/>
</g>
<g class="flip-sparks" fill="#fde68a">
	<path class="flip-spark flip-spark-1" d="M100 22 l1.6 4 4 1.6 -4 1.6 -1.6 4 -1.6 -4 -4 -1.6 4 -1.6 z"/>
	<path class="flip-spark flip-spark-2" d="M17 26 l1.2 3 3 1.2 -3 1.2 -1.2 3 -1.2 -3 -3 -1.2 3 -1.2 z"/>
	<path class="flip-spark flip-spark-3" d="M106 60 l1 2.5 2.5 1 -2.5 1 -1 2.5 -1 -2.5 -2.5 -1 2.5 -1 z"/>
</g>
<g class="flip-zzz" fill="#9fb3d1" font-family="ui-rounded, -apple-system, sans-serif" font-weight="700">
	<text class="flip-z flip-z-1" x="88" y="24" font-size="10">z</text>
	<text class="flip-z flip-z-2" x="96" y="14" font-size="13">z</text>
</g>
</svg>`;
	}

	function mount(host, opts) {
		host.innerHTML = svg(opts);
		return host.firstElementChild;
	}

	function setMood(target, mood) {
		const el = target && (target.matches && target.matches('svg.flip') ? target : target.querySelector && target.querySelector('svg.flip'));
		if (el && MOODS.includes(mood) && el.getAttribute('data-mood') !== mood) {
			el.setAttribute('data-mood', mood);
		}
	}

	const api = { svg, mount, setMood, MOODS };
	if (typeof module === 'object' && module.exports) {
		module.exports = api;
	}
	if (typeof globalThis !== 'undefined') {
		globalThis.SiliconFlip = api;
	}
})();
