/**
 * Curated Portfolio Demonstrations — High-Rise Executive Zen Sanctuary.
 */

export const FABRIC_FINISHES = [
  { id: 0, label: 'RAW HEMP', swatch: '#7c5d3f' },
  { id: 1, label: 'OBSIDIAN SILK', swatch: '#1c2330' },
  { id: 2, label: 'INDIGO LINEN', swatch: '#20385c' },
  { id: 3, label: 'TITANIUM MESH', swatch: '#7d8896' },
];

export const DEMOS = [
  {
    id: 'cloth',
    code: '01',
    stoneLabel: 'HEMP VEIL',
    title: 'GEOMETRY VIDEO CLOTH',
    subtitle: '3W×H Luma-Packed Cloth VAT · Selectable Organic Weaves',
    weirLabel: 'VEIL PHASE',
    defaultParam: 0.42,
    shadowRadius: 0.62,
    summary:
      'A 7,938-triangle cloth simulation compressed into an 80 KB grayscale H.264 video—packed side-by-side as [X | Y | Z] luma channels to bypass 4:2:0 chroma blur, then unpacked into VRAM for zero-stutter bidirectional scrubbing.',
    whyItMatters:
      'Normals are reconstructed live in the vertex shader via cross(dP/du, dP/dv) while procedural warp/weft yarn slubbing renders variegated raw brown hemp, obsidian silk, indigo linen, or titanium mesh under real window daylight and warm tungsten lamp light.',
    specs: [
      { k: 'GEOMETRY VIDEO', v: '80 KB MP4 (54×)' },
      { k: 'TOPOLOGY', v: '64×64 · 7,938 TRIS' },
      { k: 'RUNTIME COST', v: '< 0.2 ms · 1.1 MB' },
    ],
    contextualNote(param) {
      if (param < 0.28) {
        return 'PHASE I — EQUILIBRIUM DRAPE: Natural woven fabric settles softly over the obsidian monolith, catching warm desk lamp light and crisp window daylight.';
      }
      if (param < 0.68) {
        return 'PHASE II — TORSIONAL VORTEX: Scrub the stone weir to twist the cloth through its baked spiral creases while live cursor ripples respond on top.';
      }
      return 'PHASE III — CORE REVEAL: The cloth sweeps into an arched canopy, revealing the laser-etched obsidian core beneath.';
    },
  },
  {
    id: 'ferro',
    code: '02',
    stoneLabel: 'FERROFLUID',
    title: 'INK-BLACK FERROFLUID',
    subtitle: 'Zero-Mesh 3D SDF Raymarching · High-Gloss Carrier Oil',
    weirLabel: 'MAGNETIC FLUX',
    defaultParam: 0.56,
    shadowRadius: 0.48,
    summary:
      'Photorealistic deep inky-black ferrofluid suspended above the basalt dais. Rendered with zero vertex buffers via 52-step sphere-traced Signed Distance Fields and analytic gradient normals.',
    whyItMatters:
      'Its mirror-smooth oily surface reflects the live high-rise skyline, warm off-camera tungsten lamp, and subtle electric-blue dais bounce—morphing smoothly from a calm black droplet into Rosensweig magnetic spikes.',
    specs: [
      { k: 'GEOMETRY SIZE', v: '0 BYTES (SDF)' },
      { k: 'SURFACE', v: 'DEEP INKY BLACK' },
      { k: 'REFLECTIONS', v: 'LIVE OFFICE IBL' },
    ],
    contextualNote(param) {
      if (param < 0.28) {
        return 'LOW FLUX — ZEN DROPLET: Surface tension pulls the black liquid into a mirror-still obsidian orb reflecting the window skyline and warm desk lamp.';
      }
      if (param < 0.70) {
        return 'MID FLUX — ROSENSWEIG PEAKS: Rising magnetic energy pulls glossy ink ridges and orbiting droplets into smooth liquid equilibrium.';
      }
      return 'HIGH FLUX — PEAK RESONANCE: Intense field tension sculpts sharp liquid-black spires that lean subtly toward your touch or cursor.';
    },
  },
  {
    id: 'prism',
    code: '03',
    stoneLabel: 'OPTIC PRISM',
    title: 'REFRACTIVE CRYSTAL',
    subtitle: 'True Screen-Space RGB Dispersion · Live Skyline Refraction',
    weirLabel: 'DISPERSION',
    defaultParam: 0.50,
    shadowRadius: 0.34,
    summary:
      'A clear faceted optical crystal suspended above the executive desk, sampling the live offscreen HDR framebuffer behind it to refract the actual city towers, AV traffic, and basalt dais with physical RGB chromatic dispersion.',
    whyItMatters:
      'Paired with the slow shallow-water stone weir and HD camera post-processing (optical bloom, edge chromatic aberration, subtle prime-lens depth softness, and micro-grain), the UI behaves like a photographed physical space.',
    specs: [
      { k: 'OPTICS', v: 'TRUE RGB REFRACT' },
      { k: 'WATER PDE', v: 'CALM 128×32 FLOW' },
      { k: 'PIPELINE', v: 'HDR + HD CAM POST' },
    ],
    contextualNote(param) {
      if (param < 0.30) {
        return 'LOW DISPERSION — CLEAR CROWN GLASS: Pure transparent optics bend the high-rise skyline and window light across crisp hexagonal bevels.';
      }
      if (param < 0.70) {
        return 'BALANCED DISPERSION: Red, green, and blue wavelengths split cleanly through the facets while slow ripples glide across the carved channel below.';
      }
      return 'HIGH DISPERSION — FLINT SPECTRUM: Maximum refractive index separates distant city lights and lamp highlights into spectral prism edges.';
    },
  },
  {
    id: 'incense',
    code: '04',
    stoneLabel: 'INCENSE',
    title: 'SANDALWOOD INCENSE',
    subtitle: '15-Minute Live Burn · Laminar Silk Filament & Vortex Loops',
    weirLabel: 'AIRFLOW DRAFT',
    defaultParam: 0.08,
    shadowRadius: 0.22,
    summary:
      'A slender Japanese kyara sandalwood incense stick smoldering over a real-time 15-minute burn inside a carved basalt kōro boat. Three interwoven continuous 3D silk smoke ribbons ascend in a razor-thin laminar filament before breaking into curling loops and hairpin whorls.',
    whyItMatters:
      'Swipe across the rising ribbon to coil lingering loops and eddies, or blow/swipe near the glowing ember tip to feed oxygen—making the coal flare incandescent and burn faster as real ash flakes drop into the tray.',
    specs: [
      { k: 'SMOKE ENGINE', v: '3-STRAND RIBBON PDE' },
      { k: 'BURN CYCLE', v: '15:00 LIVE + ASH' },
      { k: 'EMBER', v: 'OXYGEN STOKE GLOW' },
    ],
    contextualNote(param) {
      if (param < 0.22) {
        return 'STILL AIR — LAMINAR THREAD: At zero breeze, smoke rises as a razor-narrow glassy silk line before breaking into delicate whorls and loops. Swipe near the ember tip to stoke the coal.';
      }
      if (param < 0.65) {
        return 'GENTLE DRAFT — CURLING LOOPS: Soft sanctuary airflow folds the ribbon into braided S-loops and spiral eddies; swipe across the tip to flare the ember and accelerate the 15-minute burn.';
      }
      return 'BRISK CROSS-BREEZE — CALLIGRAPHIC WHORLS: Strong airflow shears the thin silk filaments across the window light while oxygen accelerates the smoldering coal.';
    },
  },
];
