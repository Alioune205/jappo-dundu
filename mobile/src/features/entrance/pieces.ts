/**
 * Le logo en pièces détachées. Positions en fractions du côté du symbole,
 * calculées par branding/generate_splash_layers.py.
 */
export const PIECES = {
  drop: { x: 0.3958, y: 0.0181, width: 0.2, height: 0.3083 },
  left: { x: 0.0597, y: 0.1611, width: 0.4153, height: 0.7139 },
  right: { x: 0.5222, y: 0.1583, width: 0.4181, height: 0.6208 },
  hand: { x: 0.2528, y: 0.7472, width: 0.5833, height: 0.2347 },
  pulse: { x: 0.2611, y: 0.4653, width: 0.4667, height: 0.2708 },
} as const

export type Piece = keyof typeof PIECES

export const SOURCES = {
  light: {
    drop: require('../../../assets/entrance/drop.png'),
    left: require('../../../assets/entrance/left.png'),
    right: require('../../../assets/entrance/right.png'),
    hand: require('../../../assets/entrance/hand.png'),
    pulse: require('../../../assets/entrance/pulse.png'),
  },
  dark: {
    drop: require('../../../assets/entrance/drop.png'),
    left: require('../../../assets/entrance/left.png'),
    right: require('../../../assets/entrance/right-dark.png'),
    hand: require('../../../assets/entrance/hand-dark.png'),
    pulse: require('../../../assets/entrance/pulse.png'),
  },
}

/** Tracé du pouls (fractions du symbole) : la lumière au bout du trait le suit. */
export const PULSE_X = [0.27, 0.377, 0.408, 0.447, 0.49, 0.535, 0.578, 0.607, 0.72]
export const PULSE_Y = [0.637, 0.637, 0.58, 0.727, 0.479, 0.715, 0.58, 0.637, 0.637]
