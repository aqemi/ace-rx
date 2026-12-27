import React, { Component } from 'react';
import { Component as Garlands } from '../Garlands';

const PX_PER_FLAKE = 17;
const MIN_FLAKES = 30;
const MAX_FLAKES = 110;
const MIN_SIZE = 1;
const MAX_SIZE = 3;
const MIN_FALL_DURATION = 14;
const MAX_FALL_DURATION = 32;
const MIN_SWAY_DURATION = 4;
const MAX_SWAY_DURATION = 9;

function between(min, max) {
  return min + Math.random() * (max - min);
}

function createFlakes() {
  const count = Math.min(MAX_FLAKES, Math.max(MIN_FLAKES, Math.round(window.innerWidth / PX_PER_FLAKE)));

  return Array.from({ length: count }).map((_, index) => {
    const fall = between(MIN_FALL_DURATION, MAX_FALL_DURATION);
    const sway = between(MIN_SWAY_DURATION, MAX_SWAY_DURATION);
    const size = between(MIN_SIZE, MAX_SIZE);

    return {
      id: index,
      size,
      left: Math.random() * 100,
      // Smaller flakes read as further away. The floor keeps the faintest ones
      // from disappearing against the light theme's near-white background
      opacity: 0.3 + ((size - MIN_SIZE) / (MAX_SIZE - MIN_SIZE)) * 0.5,
      duration: `${fall}s, ${sway}s`,
      // Negative delay starts the loop mid-flight, so snow is already falling
      // on the first paint instead of dropping in all at once
      delay: `${-Math.random() * fall}s, ${-Math.random() * sway}s`
    };
  });
}

export default class Snowfall extends Component {
  constructor(props) {
    super(props);
    // Positions are in percentages, so the flakes survive a resize untouched
    this.flakes = createFlakes();
  }

  render() {
    if (!this.props.enabled) {
      return null;
    }

    return (
      <>
        <div className='snowfall' aria-hidden='true'>
          {this.flakes.map((flake) => (
            <div
              key={flake.id}
              className='snowfall__flake'
              style={{
                left: `${flake.left}%`,
                width: flake.size,
                height: flake.size,
                opacity: flake.opacity,
                animationDuration: flake.duration,
                animationDelay: flake.delay
              }}
            />
          ))}
        </div>

        {/* Sibling rather than a child: the snow layer clips its overflow and
            owns a stacking context the garlands should not be trapped in */}
        <Garlands />
      </>
    );
  }
}
