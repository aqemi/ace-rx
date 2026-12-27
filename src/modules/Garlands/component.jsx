import React, { Component } from 'react';

const SEGMENT_WIDTH = 64;
const MIN_SEGMENTS = 6;
const BULB_COLORS = 5;
const TWINKLE_DURATION = 2.8;
const HEIGHT = 28;
const WIRE_TOP = 5;
const SAG = 5;
// Uneven hang points keep the wire from reading as a machine-made scallop.
// Its length is coprime with the number of colors, so the pattern takes a long
// while to repeat
const DRIFT = [0, 3, 1, 4, 2, 5, 3];
const BULB_RADIUS = 3.5;
const CAP_HEIGHT = 2;

function hangPoint(index) {
  return WIRE_TOP + DRIFT[index % DRIFT.length];
}

function getLayout() {
  const width = document.documentElement.clientWidth;

  return {
    width,
    segments: Math.max(MIN_SEGMENTS, Math.round(width / SEGMENT_WIDTH))
  };
}

function buildWire(segments, step) {
  let d = `M0 ${hangPoint(0)}`;

  for (let i = 0; i < segments; i += 1) {
    const x = i * step;
    const from = hangPoint(i);
    const to = hangPoint(i + 1);
    d += ` C${x + step * 0.3} ${from + SAG},${x + step * 0.7} ${to + SAG},${x + step} ${to}`;
  }

  return d;
}

export default class Garlands extends Component {
  constructor(props) {
    super(props);
    this.state = getLayout();
    this.handleResize = this.handleResize.bind(this);
  }

  componentDidMount() {
    window.addEventListener('resize', this.handleResize);
  }

  componentWillUnmount() {
    window.removeEventListener('resize', this.handleResize);
    cancelAnimationFrame(this.resizeFrame);
  }

  handleResize() {
    cancelAnimationFrame(this.resizeFrame);
    this.resizeFrame = requestAnimationFrame(() => this.setState(getLayout()));
  }

  render() {
    const { width, segments } = this.state;
    const step = width / segments;

    return (
      <svg
        className='garlands'
        aria-hidden='true'
        viewBox={`0 0 ${width} ${HEIGHT}`}
        width={width}
        height={HEIGHT}
      >
        <path className='garlands__wire' d={buildWire(segments, step)} />

        {Array.from({ length: segments }).map((_, index) => {
          const color = (index % BULB_COLORS) + 1;
          const x = (index + 0.5) * step;
          // Both control points are pulled down by SAG, which puts the lowest
          // point of the curve three quarters of the way down
          const y = (hangPoint(index) + hangPoint(index + 1)) / 2 + SAG * 0.75;

          return (
            // eslint-disable-next-line react/no-array-index-key
            <g className={`garlands__bulb garlands__bulb--${color}`} key={index}>
              <line className='garlands__cap' x1={x} y1={y} x2={x} y2={y + CAP_HEIGHT} />
              <circle
                className='garlands__glass'
                cx={x}
                cy={y + CAP_HEIGHT + BULB_RADIUS}
                r={BULB_RADIUS}
                style={{ animationDelay: `${((color - 1) * TWINKLE_DURATION) / BULB_COLORS}s` }}
              />
            </g>
          );
        })}
      </svg>
    );
  }
}
