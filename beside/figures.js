/* Beside's two figures, Mo and Semal (soft and round, no faces). A head is a picture of the same two who live in the
   3D house (things/mo.webp and things/semal.webp). The standing drawings here (drawMo, drawSemal) are for the drawn
   house, which only shows on a device that can't do the 3D one.
   Each garment is its own group, so it can be recoloured or replaced on its own. Motion never lives in a drawing: the
   wrapper groups around it carry it. Knit and check patterns get ids unique to each picture. */
(() => {
  'use strict';
  if (window.BesideFigures) return;

  let seq = 0;
  const next = () => 'f' + (++seq);
  const SKIN_MO = '#E2AE88';
  const SKIN_SEMAL = '#E7B48F';
  const HAIR_SEMAL = '#3B2A22';
  const CHINO = '#C9A67A', CHINO_SEAM = '#B08D62';      // tan chinos
  const DENIM = '#2E3F5E', DENIM_SEAM = '#45597D';      // dark blue jeans
  // Heights, in proportion: Semal stands just a little shorter, about nine tenths. Each grows from where it stands.
  const MO_SIZE = 1.06, SEMAL_SIZE = 0.985;
  const sized = (x, y, k, body) => `<g transform="translate(${x} ${y}) scale(${k}) translate(${-x} ${-y})">${body}</g>`;

  // Knit and check, for one picture (s makes the ids unique on the page).
  function defs(s) {
    return `<defs>
<pattern id="rib-${s}" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#F5F2EC"/><rect x="3" width="1" height="4" fill="#E2DCD0"/></pattern>
<pattern id="ribc-${s}" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#EAE5DB"/><rect x="2.6" width="1.4" height="4" fill="#D3CBBD"/></pattern>
<pattern id="red-${s}" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#C8382D"/><rect x="3" width="1" height="4" fill="#B02F25"/></pattern>
<pattern id="redc-${s}" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#AE2F26"/><rect x="2.6" width="1.4" height="4" fill="#94261E"/></pattern>
<pattern id="chk-${s}" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#F4EEE6"/><rect width="3" height="6" fill="#C8382D" opacity=".75"/><rect width="6" height="3" fill="#C8382D" opacity=".75"/></pattern>
</defs>`;
  }

  // Mo: a white ribbed beanie and a puffy black jacket with stitched baffles, standing.
  function drawMo(s) {
    return sized(74, 199, MO_SIZE, `<g class="mo-outfit-legs"><rect x="58" y="158" width="14" height="34" rx="6" fill="${CHINO}"/><rect x="76" y="158" width="14" height="34" rx="6" fill="${CHINO}"/><path d="M65 166 V188 M83 166 V188" stroke="${CHINO_SEAM}" stroke-width="1.1" stroke-linecap="round"/><rect x="58" y="185" width="14" height="4" rx="2" fill="${CHINO_SEAM}"/><rect x="76" y="185" width="14" height="4" rx="2" fill="${CHINO_SEAM}"/><ellipse cx="64" cy="194" rx="11" ry="5" fill="#121317"/><ellipse cx="84" cy="194" rx="11" ry="5" fill="#121317"/></g>
<g class="mo-outfit-puffer"><rect x="37" y="98" width="18" height="54" rx="9" fill="#1B1D23"/><path d="M38 116 Q46 119 54 116 M38 132 Q46 135 54 132" stroke="#343842" stroke-width="1.4" fill="none"/><rect x="47" y="90" width="54" height="76" rx="22" fill="#16181D"/><path d="M49 110 Q74 117 99 110 M48 128 Q74 135 100 128 M49 146 Q74 153 99 146" stroke="#343842" stroke-width="1.6" fill="none"/><path d="M56 98 Q52 120 56 150" stroke="#FFFFFF" stroke-opacity=".08" stroke-width="5" fill="none" stroke-linecap="round"/><line x1="74" y1="96" x2="74" y2="164" stroke="#2C3038" stroke-width="1.2"/><rect x="55" y="82" width="38" height="17" rx="8" fill="#1F2127"/><g transform="rotate(-18 101 102)"><rect x="92" y="98" width="18" height="52" rx="9" fill="#1B1D23"/><path d="M93 116 Q101 119 109 116 M93 132 Q101 135 109 132" stroke="#343842" stroke-width="1.4" fill="none"/></g></g>
<g class="mo-hands"><circle cx="46" cy="153" r="6" fill="${SKIN_MO}"/><circle cx="115" cy="149" r="6" fill="${SKIN_MO}"/></g>
<circle cx="74" cy="62" r="25" fill="${SKIN_MO}"/>
<g class="mo-outfit-beanie"><path d="M46 64 C44 24 104 24 102 64 Z" fill="url(#rib-${s})"/><rect x="46" y="51" width="56" height="15" rx="7.5" fill="url(#ribc-${s})"/></g>`);
  }

  // Semal (they/them): a red ribbed beanie, a black coat, a red and white check scarf, long wavy dark hair.
  // Hair and scarf come in layers (back hair, scarf band, front locks, scarf tail) so each can be swapped.
  function drawSemal(s) {
    return sized(143, 199, SEMAL_SIZE, `<path class="semal-hair-back" d="M120 60 C118 32 168 32 166 60 L166 90 L120 90 Z" fill="${HAIR_SEMAL}"/>
<g class="semal-outfit-legs"><rect x="129" y="164" width="11" height="28" rx="5" fill="${DENIM}"/><rect x="146" y="164" width="11" height="28" rx="5" fill="${DENIM}"/><path d="M134.5 170 V189 M151.5 170 V189" stroke="${DENIM_SEAM}" stroke-width="1" stroke-linecap="round" stroke-dasharray="2 1.6"/><ellipse cx="134" cy="194" rx="9.5" ry="5" fill="#121317"/><ellipse cx="152" cy="194" rx="9.5" ry="5" fill="#121317"/></g>
<g class="semal-outfit-coat"><rect x="160" y="100" width="14" height="50" rx="7" fill="#1C1D22"/><path d="M124 92 Q143 86 162 92 L172 170 Q143 177 114 170 Z" fill="#15161A"/><path d="M133 94 L143 124 L153 94" stroke="#2D2F36" stroke-width="1.6" fill="none"/><circle cx="143" cy="134" r="1.8" fill="#2D2F36"/><circle cx="143" cy="150" r="1.8" fill="#2D2F36"/><g transform="rotate(16 120 104)"><rect x="113" y="100" width="14" height="50" rx="7" fill="#1C1D22"/></g></g>
<g class="semal-hands"><circle cx="108" cy="149" r="5.5" fill="${SKIN_SEMAL}"/><circle cx="167" cy="152" r="5.5" fill="${SKIN_SEMAL}"/></g>
<circle cx="143" cy="62" r="23" fill="${SKIN_SEMAL}"/>
<g class="semal-outfit-scarf-band"><rect x="122" y="80" width="42" height="15" rx="7.5" fill="url(#chk-${s})"/></g>
<g class="semal-hair-front"><path d="M121 56 C116 70 119 84 116 98 C113 110 116 120 124 125 C122 117 127 112 128 104 C129 94 126 86 128 74 C129 68 129 62 129 58 Z" fill="${HAIR_SEMAL}"/><path d="M165 56 C170 70 167 84 170 98 C173 110 170 120 162 125 C164 117 159 112 158 104 C157 94 160 86 158 74 C157 68 157 62 157 58 Z" fill="${HAIR_SEMAL}"/><path d="M121 70 C119 84 121 96 118 108 M165 70 C167 84 165 96 168 108" stroke="#5C4235" stroke-width="1.2" fill="none" stroke-linecap="round"/></g>
<g class="semal-outfit-scarf-tail"><g transform="rotate(5 152 90)"><rect x="146" y="88" width="12" height="36" rx="4" fill="url(#chk-${s})"/><path d="M147 124 v4 M150 124 v4 M153 124 v4 M156 124 v4" stroke="#C8382D" stroke-width="1.2"/></g></g>
<g class="semal-outfit-beanie"><path d="M119 59 C117 29 169 29 167 59 Z" fill="url(#red-${s})"/><rect x="117" y="49" width="52" height="14" rx="7" fill="url(#redc-${s})"/></g>`);
  }

  const DRAW = { mo: drawMo, semal: drawSemal };
  const NAME = { mo: 'Mo', semal: 'Semal' };
  const LOOK = { mo: 'in a white beanie, a black puffer jacket and tan chinos', semal: 'in a red beanie, a black coat, a check scarf and dark blue jeans' };
  // Both boxes are the same height, so side by side they keep their heights.
  const BOX = { mo: '23 18 102 188', semal: '92 18 102 188' };

  // One person, wrapped so motion can be added: .fig-move (bob, hop) holds .fig-pose (lean), which holds the drawing.
  const wrap = (who, body) => `<g class="fig-move fig-${who}" data-fig="${who}"><g class="fig-pose">${body}</g></g>`;
  const a11y = (label) => (label ? `role="img" aria-label="${String(label).replace(/"/g, '')}"` : 'aria-hidden="true"');

  // One person standing. pose 'head': the portrait, for round pictures and for a camera that is off.
  function figure(who, o) {
    o = o || {};
    who = DRAW[who] ? who : 'mo';
    const label = o.label === '' ? '' : (o.label || (o.name || NAME[who]) + ', ' + LOOK[who]);
    if (o.pose === 'head') return `<img class="fig fig-head" data-fig="${who}" src="things/${who}.webp" alt="${String(label).replace(/"/g, '')}" draggable="false" decoding="async">`;
    const s = next();
    return `<svg class="fig ${o.cls || ''}" viewBox="${BOX[who]}" ${a11y(label)} focusable="false">${defs(s)}${wrap(who, DRAW[who](s))}</svg>`;
  }

  // A soft heart, for the one that floats across.
  const softHeart = (cls) => `<svg class="${cls || ''}" viewBox="-12 -12 24 24" aria-hidden="true" focusable="false"><path d="M0 9 C-9 3.5 -10 -2.5 -5.5 -5 C-2.8 -6.4 -0.8 -5 0 -3 C0.8 -5 2.8 -6.4 5.5 -5 C10 -2.5 9 3.5 0 9 Z" fill="#E8907A"/></svg>`;

  window.BesideFigures = { figure, softHeart, NAME };
})();
