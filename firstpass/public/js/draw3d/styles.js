// The 3D view's visual styles, named as the CAD original names them: what is drawn of a surface or a solid. faces is how
// solid its faces are (0 leaves them out, so lines behind them show; under 1 they are see-through), edges whether the
// edges of its triangles are drawn, and gain how strongly. 2D Wireframe is not here: it is the plan view (ui/view3.js).
export const STYLES = {
  wireframe: { label: 'Wireframe', faces: 0, edges: true, gain: 2.6 },
  shaded: { label: 'Shaded', faces: 1, edges: false, gain: 1 },
  edges: { label: 'Shaded with Edges', faces: 1, edges: true, gain: 1.5 },
  xray: { label: 'X-Ray', faces: 0.4, edges: true, gain: 1.5 },
};
export const FIRST_STYLE = 'shaded';
