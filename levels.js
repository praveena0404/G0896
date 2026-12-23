// Normalized coordinates (0..1) so experiments adapt cleanly to any screen size.

window.WORKSHOP_LEVELS = [
  {
    id: 1,
    code: 'EXP 01',
    title: 'Law of Reflection',
    objective: 'Rotate the heliostat mirror so the reflected sunbeam illuminates the solar collector.',
    sun: { x: 0.14, y: 0.18, angle: 0.42 },
    heliostats: [
      { id: 'H1', x: 0.42, y: 0.48, angle: -0.4, length: 110, label: 'Rig A' }
    ],
    collectors: [
      {
        id: 'C1',
        label: 'Collector α',
        freq: 261.63, // C4
        radius: 26,
        motion: { type: 'static', x: 0.78, y: 0.35 }
      }
    ],
    baffles: []
  },
  {
    id: 2,
    code: 'EXP 02',
    title: 'Moving Track Collector',
    objective: 'Track the moving solar collector along its workshop rail until it reaches 100% charge.',
    sun: { x: 0.12, y: 0.2, angle: 0.35 },
    heliostats: [
      { id: 'H1', x: 0.38, y: 0.52, angle: -0.5, length: 115, label: 'Rig A' }
    ],
    collectors: [
      {
        id: 'C1',
        label: 'Collector α',
        freq: 329.63, // E4
        radius: 26,
        motion: { type: 'linear', x1: 0.74, y1: 0.24, x2: 0.74, y2: 0.74, speed: 0.45 }
      }
    ],
    baffles: []
  },
  {
    id: 3,
    code: 'EXP 03',
    title: 'Dual-Bounce Relay',
    objective: 'Route the sunbeam around the acoustic baffle using two heliostat rigs.',
    sun: { x: 0.12, y: 0.22, angle: 0.3 },
    heliostats: [
      { id: 'H1', x: 0.34, y: 0.36, angle: -0.2, length: 105, label: 'Rig A' },
      { id: 'H2', x: 0.34, y: 0.76, angle: 0.65, length: 105, label: 'Rig B' }
    ],
    collectors: [
      {
        id: 'C1',
        label: 'Collector α',
        freq: 392.0, // G4
        radius: 26,
        motion: { type: 'linear', x1: 0.76, y1: 0.28, x2: 0.84, y2: 0.68, speed: 0.4 }
      }
    ],
    baffles: [
      { x1: 0.54, y1: 0.16, x2: 0.54, y2: 0.62 }
    ]
  },
  {
    id: 4,
    code: 'EXP 04',
    title: 'Harmonic Pendulum',
    objective: 'Illuminate the swinging pendulum collector to build its acoustic resonance.',
    sun: { x: 0.14, y: 0.18, angle: 0.48 },
    heliostats: [
      { id: 'H1', x: 0.44, y: 0.55, angle: -0.35, length: 110, label: 'Rig A' },
      { id: 'H2', x: 0.72, y: 0.78, angle: 0.2, length: 100, label: 'Rig B' }
    ],
    collectors: [
      {
        id: 'C1',
        label: 'Pendulum α',
        freq: 440.0, // A4
        radius: 25,
        motion: { type: 'pendulum', cx: 0.72, cy: 0.18, length: 0.32, amplitude: 0.65, speed: 1.1 }
      }
    ],
    baffles: [
      { x1: 0.58, y1: 0.42, x2: 0.58, y2: 0.86 }
    ]
  },
  {
    id: 5,
    code: 'EXP 05',
    title: 'The Grand Resonance',
    objective: 'Charge both moving collectors using two sunbeams and three heliostat rigs.',
    sun: { x: 0.12, y: 0.22, angle: 0.35 },
    extraSuns: [
      { x: 0.12, y: 0.78, angle: -0.35 }
    ],
    heliostats: [
      { id: 'H1', x: 0.36, y: 0.38, angle: -0.3, length: 105, label: 'Rig A' },
      { id: 'H2', x: 0.36, y: 0.64, angle: 0.3, length: 105, label: 'Rig B' },
      { id: 'H3', x: 0.62, y: 0.5, angle: 0.0, length: 105, label: 'Rig C' }
    ],
    collectors: [
      {
        id: 'C1',
        label: 'Collector α',
        freq: 261.63, // C4
        radius: 24,
        motion: { type: 'orbit', cx: 0.8, cy: 0.3, rx: 0.07, ry: 0.09, speed: 0.9 }
      },
      {
        id: 'C2',
        label: 'Collector β',
        freq: 392.0, // G4
        radius: 24,
        motion: { type: 'linear', x1: 0.74, y1: 0.78, x2: 0.88, y2: 0.64, speed: 0.5 }
      }
    ],
    baffles: [
      { x1: 0.5, y1: 0.12, x2: 0.5, y2: 0.38 },
      { x1: 0.5, y1: 0.64, x2: 0.5, y2: 0.88 }
    ]
  }
];
