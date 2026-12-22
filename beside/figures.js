/* Beside's two people, Mo and Semal (soft and round, no faces). A head is a picture of the same two who live in the 3D
   house (things/mo.webp and things/semal.webp), so every round picture in the app is the same person. */
(() => {
  'use strict';
  if (window.BesideFigures) return;
  const NAME = { mo: 'Mo', semal: 'Semal' };
  const LOOK = { mo: 'in a white beanie and a black puffer jacket', semal: 'in a red beanie, a black coat and a check scarf' };
  // One head. label '' says nothing to a screen reader, for when the name is written beside it.
  function figure(who, o) {
    o = o || {};
    who = NAME[who] ? who : 'mo';
    const label = o.label === '' ? '' : (o.label || (o.name || NAME[who]) + ', ' + LOOK[who]);
    return `<img class="fig fig-head" data-fig="${who}" src="things/${who}.webp" alt="${String(label).replace(/"/g, '')}" draggable="false" decoding="async">`;
  }
  const softHeart = () => '<svg viewBox="-12 -12 24 24" aria-hidden="true" focusable="false"><path d="M0 9 C-9 3.5 -10 -2.5 -5.5 -5 C-2.8 -6.4 -0.8 -5 0 -3 C0.8 -5 2.8 -6.4 5.5 -5 C10 -2.5 9 3.5 0 9 Z" fill="#E8907A"/></svg>';
  window.BesideFigures = { figure, softHeart, NAME };
})();
