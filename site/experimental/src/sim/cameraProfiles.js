/**
 * Device-Aware Camera Detection & Optical Lens Profiles.
 * Matches both the physical camera/phone silhouette reflected in the high-rise night window
 * AND the HD post-processing optical pipeline (sharpness, scatter, flare, CA, grain, tone).
 *
 * Optional optical fields on `lens` (defaults supplied by `opticsOf`):
 *   scatter  broad veiling-glare fraction, 0.3-2% (derived from bloom if absent)
 *   psf      core point-spread sigma in output sensor pixels
 *   shake    camera micro-motion RMS in output pixels (small for tripod)
 */

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Complete optical description for a lens, filling any field a profile omits. */
export function opticsOf(lens) {
  return {
    ...lens,
    scatter: lens.scatter ?? clamp(0.003 + lens.bloom * 0.015, 0.003, 0.02),
    psf: lens.psf ?? 0.55,
    shake: lens.shake ?? 0.03,
  };
}

export const CAMERA_PROFILES = {
  camcorder: {
    id: 'camcorder',
    shapeId: 0, // Pro HD Camcorder with lens barrel, flip LCD, red REC tally LED
    label: 'HD CAMCORDER',
    shortLabel: 'HD CAM',
    desc: '35mm HD cinema camcorder — subtle anamorphic flare, optical CA, organic CMOS grain',
    lens: {
      ca: 0.0058,
      bloom: 0.44,
      anamorphic: 0.34,
      grain: 0.025,
      sharpen: 0.0,
      dof: 0.42,
      vig: 0.48,
      exposure: 1.06,
      warmth: 0.015,
      scatter: 0.009, // broad veiling-glare fraction (energy-conserving)
      psf: 0.56, // optical core sigma in output pixels
      shake: 0.03, // micro-motion RMS in output pixels (tripod vs handheld)
    },
  },
  s26ultra: {
    id: 's26ultra',
    shapeId: 1, // Sharp-corner titanium slab + vertical quad-lens array + laser AF
    label: 'GALAXY S26 ULTRA',
    shortLabel: 'S26 ULTRA',
    desc: '200MP flagship quad-lens optics — crisp computational micro-contrast, clean Nightography HDR',
    lens: {
      ca: 0.0014,
      bloom: 0.24,
      anamorphic: 0.04,
      grain: 0.0085,
      sharpen: 0.38,
      dof: 0.18,
      vig: 0.28,
      exposure: 1.15,
      warmth: 0.0,
      scatter: 0.0045, // broad veiling-glare fraction (energy-conserving)
      psf: 0.5, // optical core sigma in output pixels
      shake: 0.14, // micro-motion RMS in output pixels (tripod vs handheld)
    },
  },
  iphonepro: {
    id: 'iphonepro',
    shapeId: 2, // Rounded titanium slab + triangular triple-lens plateau
    label: 'IPHONE PRO',
    shortLabel: 'IPHONE PRO',
    desc: 'Triple-lens Photonic optics — creamy warm highlight rolloff, soft shallow depth',
    lens: {
      ca: 0.0020,
      bloom: 0.32,
      anamorphic: 0.08,
      grain: 0.012,
      sharpen: 0.18,
      dof: 0.28,
      vig: 0.34,
      exposure: 1.10,
      warmth: 0.042,
      scatter: 0.0055, // broad veiling-glare fraction (energy-conserving)
      psf: 0.52, // optical core sigma in output pixels
      shake: 0.16, // micro-motion RMS in output pixels (tripod vs handheld)
    },
  },
  pixelpro: {
    id: 'pixelpro',
    shapeId: 3, // Titanium phone + horizontal visor camera bar
    label: 'PIXEL PRO',
    shortLabel: 'PIXEL PRO',
    desc: 'HDR+ computational visor — punchy shadow contrast, cool-neutral fidelity',
    lens: {
      ca: 0.0018,
      bloom: 0.28,
      anamorphic: 0.05,
      grain: 0.011,
      sharpen: 0.28,
      dof: 0.22,
      vig: 0.36,
      exposure: 1.09,
      warmth: -0.02,
      scatter: 0.005, // broad veiling-glare fraction (energy-conserving)
      psf: 0.5, // optical core sigma in output pixels
      shake: 0.18, // micro-motion RMS in output pixels (tripod vs handheld)
    },
  },
};

export const CAMERA_ORDER = ['camcorder', 's26ultra', 'iphonepro', 'pixelpro'];

/**
 * Detect user's physical device asynchronously (using Client Hints where available
 * for accurate Galaxy S26 Ultra / S25 Ultra / Pixel model detection, falling back to UA).
 */
export async function detectUserCameraProfile() {
  const ua = navigator.userAgent || '';
  let modelStr = '';

  try {
    if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
      const hints = await navigator.userAgentData.getHighEntropyValues(['model', 'platform']);
      modelStr = `${hints.model || ''} ${hints.platform || ''}`;
    }
  } catch {
    // Client hints unavailable; fall back to UA string
  }

  const combined = `${ua} ${modelStr}`.toLowerCase();
  const isTouchMobile =
    /android|iphone|ipad|ipod|mobile/i.test(combined) ||
    (navigator.maxTouchPoints > 1 && window.innerWidth < 920);

  if (!isTouchMobile) {
    return { detectedId: 'camcorder', isPhone: false, detectedModelLabel: 'HD CAMCORDER' };
  }

  // Samsung Galaxy Ultra family (SM-S948 = S26 Ultra, SM-S938 = S25 Ultra, SM-S928 = S24 Ultra, SM-S918 = S23 Ultra)
  if (/sm-s948|s26\s*ultra/i.test(combined)) {
    return { detectedId: 's26ultra', isPhone: true, detectedModelLabel: 'GALAXY S26 ULTRA' };
  }
  if (/sm-s9[123]8|samsung|galaxy/i.test(combined)) {
    return { detectedId: 's26ultra', isPhone: true, detectedModelLabel: 'GALAXY ULTRA' };
  }
  if (/pixel/i.test(combined)) {
    return { detectedId: 'pixelpro', isPhone: true, detectedModelLabel: 'PIXEL PRO' };
  }
  if (/iphone|ipad|ipod/i.test(combined)) {
    return { detectedId: 'iphonepro', isPhone: true, detectedModelLabel: 'IPHONE PRO' };
  }

  // Generic mobile phone defaults to flagship slab optics (S26 Ultra silhouette) with HD Camcorder toggle
  return { detectedId: 's26ultra', isPhone: true, detectedModelLabel: 'MOBILE CAM' };
}
