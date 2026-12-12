export const FABRIC_FINISHES = [
  { id: 0, label: 'Natural linen', swatch: '#cca477' },
  { id: 1, label: 'Obsidian silk', swatch: '#303649' },
  { id: 2, label: 'Indigo linen', swatch: '#315895' },
  { id: 3, label: 'Titanium mesh', swatch: '#a9b6c1' },
];

export const DEMOS = [
  {
    id: 'cloth',
    code: '01',
    title: 'Handkerchief',
    weirLabel: 'Drop',
    defaultParam: 0,
    subtitle: 'Catch the linen or draw it across the desk.',
    summary:
      'Drag the river stone back to suspend the handkerchief. Let go to resume the drop, or catch a fold as it falls.',
    whyItMatters:
      'A sideways stroke wipes water off the basalt. Pull up to lift, then let go. The stone remembers where you interrupted the drop.',
    specs: [],
    contextualNote: (t) =>
      t > 0.99 ? 'Tap the linen drawer to replay.' : 'Touch a fold to take hold of it.',
  },
  {
    id: 'ferro',
    code: '02',
    title: 'Ferrofluid',
    weirLabel: 'Field',
    defaultParam: 0.57,
    subtitle: 'Move a second magnet through the field.',
    summary:
      'Drag near the black liquid to draw out a cluster of peaks. Slide the river stone to vary the strength of the main magnet.',
    whyItMatters: 'Turn the ring light on and watch its reflection split across the curved tips.',
    specs: [],
    contextualNote: (t) =>
      t < 0.3 ? 'Surface tension rounds off the peaks.' : 'Follow the peaks as the magnet moves.',
  },
  {
    id: 'prism',
    code: '03',
    title: 'Gemstones',
    weirLabel: 'Stone',
    defaultParam: 0,
    subtitle: 'Ten stones, three cuts.',
    summary:
      'Slide the river stone to change the specimen. Drag the crystal to rotate it. Choose a new cut from the open drawer.',
    whyItMatters:
      'Watch how long paths through the stone deepen its color. The intermediate colors blend between specimens.',
    specs: [],
    contextualNote: () => 'Rotate the stone against the skyline to follow the reflections inside its facets.',
  },
  {
    id: 'incense',
    code: '04',
    title: 'Sandalwood',
    weirLabel: 'Airflow',
    defaultParam: 0.06,
    subtitle: 'A fifteen-minute burn in carved wood.',
    summary:
      'Touch near the ember to blow toward it. Stroke the plume slowly to curl the smoke or swipe quickly to scatter it.',
    whyItMatters: 'The river stone controls the draft. Move around the desk to blow from a new direction.',
    specs: [],
    contextualNote: (t) =>
      t < 0.25 ? 'Still air lets the smoke rise in a fine thread.' : 'Follow the draft above the ember.',
  },
];
